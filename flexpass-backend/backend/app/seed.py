"""Наполнение базы: залы, прогноз модели, история посещаемости, карта, рынок и синтетическая история броней.

Реальные данные (verified): названия и адреса залов из OpenStreetMap, рыночные цифры с источниками.
Всё про посещения, брони, выручку и выплаты демо-залов — синтетика (is_synthetic = true),
с допущениями ниже. Ничего синтетического не выдаётся за реальное.
"""
import json
import math
import random
import secrets
import uuid
from datetime import date, datetime, timedelta

from psycopg.types.json import Jsonb

from . import auth, ml, services, settings
from . import pricing as P
from .db import create_schema
from .timeutil import BISHKEK

DEMO_DOMAIN = "flexpass.test"          # демо-аккаунты: name@flexpass.test (такой почты нет — писем не будет)
DEMO_BALANCE = 5000

# Допущения синтетической истории броней (для страницы «Инвесторам» и кабинета зала)
HISTORY_DAYS = 28
RATE_BY_CLASS = {"standard": 0.9, "advanced": 0.7, "premium": 0.45}   # брони в час при пустом зале
WEEKEND_FACTOR = 0.8
STATUS_SHARES = [("arrived", 0.86), ("no_show", 0.05), ("cancelled", 0.06), ("late_cancel", 0.03)]
SEED = 42


def demo_file():
    return settings.SECRETS_DIR / "demo_accounts.json"


def demo_accounts(gym_ids: list[str]) -> dict:
    """Демо-аккаунты: клиент с балансом и владелец каждого зала-примера. Пароли случайные, хранятся только
    в backend/.secrets/demo_accounts.json (в .gitignore) и не меняются при пересборке базы."""
    settings.SECRETS_DIR.mkdir(parents=True, exist_ok=True)
    path = demo_file()
    data = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    wanted = {"client": f"client@{DEMO_DOMAIN}", **{gid: f"owner-{gid}@{DEMO_DOMAIN}" for gid in gym_ids}}
    changed = False
    for key, login in wanted.items():
        if key not in data:
            data[key] = {"login": login, "password": secrets.token_urlsafe(12)}
            changed = True
    stale = [k for k in data if k not in wanted]          # владельцы примеров, которых больше нет
    for k in stale:
        del data[k]
    if changed or stale:
        path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    return data


def _demo_user(conn, login: str, password: str, role: str, first: str, last: str, now: datetime, **extra) -> uuid.UUID:
    uid = uuid.uuid5(uuid.NAMESPACE_URL, f"flexpass-demo:{login}")   # тот же id при каждой пересборке
    conn.execute(
        """INSERT INTO users (id, role, email, password_hash, first_name, last_name, birth_year, profile, consent_at,
                              balance, is_demo, created_at)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, true, %s)
           ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash, deleted_at = NULL,
                failed_logins = 0, locked_until = NULL""",
        (uid, role, login, auth.hash_password(password), first, last, extra.get("birth_year"),
         Jsonb(extra.get("profile", {})), now, extra.get("balance", 0), now))
    return uid


def load_gyms(conn, now: datetime) -> list[dict]:
    """Залы-примеры из gyms.json (синтетика) и их демо-владельцы; демо-клиент с балансом.
    Примеров, которых больше нет в gyms.json, в базе тоже не остаётся (вместе с их бронями и демо-владельцами)."""
    data = json.loads((settings.DATA_DIR / "gyms.json").read_text(encoding="utf-8"))
    gyms = data["gyms"]
    ids = [g["id"] for g in gyms]
    old = conn.execute("SELECT id, owner_id FROM gyms WHERE is_demo AND NOT (id = ANY(%s))", (ids,)).fetchall()
    if old:
        conn.execute("DELETE FROM gyms WHERE id = ANY(%s)", ([r["id"] for r in old],))
        conn.execute("DELETE FROM users WHERE is_demo AND role = 'gym' AND id = ANY(%s)",
                     ([r["owner_id"] for r in old if r["owner_id"]],))
    accounts = demo_accounts(ids)
    c = accounts["client"]
    _demo_user(conn, c["login"], c["password"], "client", "Демо", "Клиент", now, birth_year=2004,
               balance=DEMO_BALANCE, profile={"goal": "fit", "interests": ["fitness"], "times": ["day"],
                                              "district": "Центр"})
    for g in gyms:
        a = accounts[g["id"]]
        owner = _demo_user(conn, a["login"], a["password"], "gym", "Демо", "Владелец", now)
        conn.execute(
            """INSERT INTO gyms (id, name, district, class, type, capacity, monthly_som, price_min, price_max,
                                 max_our_per_hour, closed_hours, default_price_min, default_price_max, default_max_our,
                                 open_hour, close_hour, is_demo, source, owner_id, status, lat, lon)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'approved', %s, %s)
               ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, district = EXCLUDED.district,
                    class = EXCLUDED.class, type = EXCLUDED.type, capacity = EXCLUDED.capacity,
                    monthly_som = EXCLUDED.monthly_som, default_price_min = EXCLUDED.default_price_min,
                    default_price_max = EXCLUDED.default_price_max, default_max_our = EXCLUDED.default_max_our,
                    owner_id = EXCLUDED.owner_id, lat = EXCLUDED.lat, lon = EXCLUDED.lon""",
            (g["id"], g["name"], g["district"], g["class"], g["type"], g["capacity"], g.get("monthly_som"),
             g["price_min"], g["price_max"], g["max_our_per_hour"], g.get("closed_hours", []),
             g["price_min"], g["price_max"], g["max_our_per_hour"], g.get("open_hour", 7), g.get("close_hour", 22),
             True, "synthetic", owner, g.get("lat"), g.get("lon")),
        )
    return gyms


def load_places(conn) -> int:
    """Каталог настоящих мест: data/catalog.json (model/fetch_catalog.py) → таблица places."""
    path = settings.DATA_DIR / "catalog.json"
    if not path.exists():
        return 0
    data = json.loads(path.read_text(encoding="utf-8"))
    fetched = (data.get("fetched_at") or "")[:10] or None
    conn.execute("DELETE FROM places")
    with conn.cursor() as cur:
        cur.executemany(
            """INSERT INTO places (id, osm, name, category, address, phone, website, instagram, opening_hours,
                                   lat, lon, source, source_url, fetched_at)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            [(p["id"], p.get("osm"), p["name"], p["category"], p.get("address"), p.get("phone"), p.get("website"),
              p.get("instagram"), p.get("opening_hours"), p["lat"], p["lon"], p["source"], p.get("source_url"), fetched)
             for p in data["places"]])
    return len(data["places"])


def _poisson(rng: random.Random, lam: float) -> int:
    """Число событий Пуассона (алгоритм Кнута — для маленьких λ хватает)."""
    if lam <= 0:
        return 0
    limit, k, p = math.exp(-lam), 0, 1.0
    while True:
        p *= rng.random()
        if p <= limit:
            return k
        k += 1


def generate_history(conn, now: datetime, days: int = HISTORY_DAYS) -> int:
    """Синтетические брони демо-залов за прошлые дни: больше там, где зал пустой и цена ниже.

    Загрузка часа — из attendance_hourly (тот же генератор, на котором училась модель).
    Цена — по формуле сервиса. Статусы — по долям STATUS_SHARES (допущение).
    """
    conn.execute("DELETE FROM bookings WHERE is_synthetic")
    rng = random.Random(SEED)
    today = now.astimezone(BISHKEK).date()
    start = today - timedelta(days=days)
    days = (today - (start - timedelta(days=start.weekday()))).days  # с понедельника: первая неделя выплат полная
    gyms = conn.execute("SELECT * FROM gyms WHERE is_demo ORDER BY id").fetchall()
    used: set[str] = set()
    rows = []
    for g in gyms:
        att = {(r["ts"].date(), r["ts"].hour): float(r["load"]) for r in conn.execute(
            "SELECT ts, load FROM attendance_hourly WHERE gym_id = %s AND ts >= %s AND ts < %s",
            (g["id"], today - timedelta(days=days), today)).fetchall()}
        for back in range(days, 0, -1):
            day = today - timedelta(days=back)
            factor = WEEKEND_FACTOR if day.weekday() >= 5 else 1.0
            for hour in P.HOURS:
                load = att.get((day, hour))
                if load is None or hour in (g["closed_hours"] or []):
                    continue
                price = P.visit_price(load, g["default_price_min"], g["default_price_max"])
                if price is None:
                    continue
                lam = RATE_BY_CLASS[g["class"]] * factor * (1 - min(load, 1.0)) ** 1.5
                n = min(_poisson(rng, lam), g["default_max_our"])
                for _ in range(n):
                    status = _pick_status(rng)
                    while True:
                        code = "FP-" + "".join(rng.choice(services.CODE_ALPHABET) for _ in range(4))
                        if code not in used:
                            used.add(code)
                            break
                    start = datetime(day.year, day.month, day.day, hour, tzinfo=BISHKEK)
                    created = start - timedelta(minutes=rng.randint(70, 60 * 20))
                    refund, checked, cancelled = 0, None, None
                    if status == "arrived":
                        checked = start + timedelta(minutes=rng.randint(0, 40))
                    elif status == "cancelled":
                        refund, cancelled = price, start - timedelta(minutes=rng.randint(60, 600))
                    elif status == "late_cancel":
                        refund, cancelled = P.js_round(price * P.LATE_CANCEL_REFUND), start - timedelta(minutes=rng.randint(5, 55))
                    else:  # no_show
                        refund = P.no_show_refund(price)
                    created = min(created, cancelled or created)
                    rows.append((code, g["id"], day, hour, price, status, refund, created, checked, cancelled,
                                 start + timedelta(hours=1) if status == "no_show" else None))
    with conn.cursor() as cur:
        cur.executemany(
            """INSERT INTO bookings (code, gym_id, client_id, day, hour, price, status, refund, created_at,
                                     checked_in_at, cancelled_at, settled_at, is_synthetic)
               VALUES (%s, %s, NULL, %s, %s, %s, %s, %s, %s, %s, %s, %s, true)""", rows)
    return len(rows)


def _pick_status(rng: random.Random) -> str:
    x, acc = rng.random(), 0.0
    for status, share in STATUS_SHARES:
        acc += share
        if x < acc:
            return status
    return STATUS_SHARES[-1][0]


def seed(conn, now: datetime, reset: bool = False, history: bool = True) -> dict:
    create_schema(conn, reset=reset)
    report = {"gyms": len(load_gyms(conn, now))}
    report["forecast_rows"] = ml.load_forecasts(conn)
    report["attendance_rows"] = ml.load_attendance(conn)
    report["places"] = load_places(conn)
    if history:
        report["synthetic_bookings"] = generate_history(conn, now)
        conn.execute("DELETE FROM payouts WHERE is_synthetic")
        report["closed_weeks"] = services.close_weeks(conn, now)
    ml.set_meta(conn, "seeded_at", now.isoformat())
    return report
