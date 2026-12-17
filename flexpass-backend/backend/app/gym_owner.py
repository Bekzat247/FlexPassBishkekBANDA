"""Зал, который зарегистрировался сам: данные зала, юридические данные, документ, проверка командой.

Новый зал — status 'pending' («На проверке»): кабинет и настройки работают, клиенты зал не видят и забронировать
не могут. Одобряет команда: python backend/manage.py approve-gym <id> (или reject-gym).
"""
import re
import secrets
from datetime import datetime
from pathlib import Path

from psycopg.types.json import Jsonb

from . import settings
from .services import ApiError

CATEGORIES = {"fitness": "gym", "yoga": "yoga", "pilates": "pilates"}   # категория каталога → вид зала
DISTRICTS = ("Центр", "Золотой квадрат", "Джал", "Асанбай", "Восток-5", "Аламедин-1", "7 мкр", "11 мкр", "Другой")
OPEN_FROM, CLOSE_TO = 7, 23     # прогноз модели — часы 07:00–22:00, значит зал может работать в пределах 07:00–23:00
DOC_TYPES = {b"\xff\xd8\xff": ("jpg", "image/jpeg"), b"\x89PNG": ("png", "image/png"), b"%PDF": ("pdf", "application/pdf")}


def _place(conn, place_id: str) -> dict | None:
    """Место из каталога (таблица places, её заполняет seed из catalog.json)."""
    return conn.execute("SELECT * FROM places WHERE id = %s", (place_id,)).fetchone()


def _text(value, what: str, lo: int, hi: int, required: bool = True) -> str | None:
    value = " ".join(value.split()) if isinstance(value, str) else ""
    if not value and not required:
        return None
    if not lo <= len(value) <= hi:
        raise ApiError(400, "bad_gym", f"{what}: от {lo} до {hi} символов.")
    return value


def _int(value, what: str, lo: int, hi: int) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        raise ApiError(400, "bad_gym", f"{what}: укажите число.")
    if not lo <= n <= hi:
        raise ApiError(400, "bad_gym", f"{what}: от {lo} до {hi}.")
    return n


def _memberships(items) -> list[dict]:
    """Абонементы зала: название, цена, срок в днях или число посещений. До 10 штук."""
    items = items if isinstance(items, list) else []
    if len(items) > 10:
        raise ApiError(400, "bad_gym", "Абонементов — не больше 10.")
    out = []
    for m in items:
        m = m if isinstance(m, dict) else {}
        kind = m.get("kind")
        if kind not in ("days", "visits"):
            raise ApiError(400, "bad_gym", "Абонемент: выберите срок (дней) или число посещений.")
        out.append({"name": _text(m.get("name"), "Название абонемента", 1, 60),
                    "price": _int(m.get("price"), "Цена абонемента, сом", 1, 200_000),
                    "kind": kind, "amount": _int(m.get("amount"), "Срок или число посещений", 1, 365)})
    return out


def class_by_price(price_max: int) -> str:
    """Класс зала для тарифов — по максимальной цене визита (как у примеров: 400 / 600 / 1 000 сом)."""
    return "standard" if price_max <= 450 else "advanced" if price_max <= 700 else "premium"


def validate_profile(conn, g, place_required: bool = True) -> dict:
    """Данные зала из формы (регистрация и «Настройки»). Место из каталога — название, адрес и вид берём оттуда."""
    g = g if isinstance(g, dict) else {}
    out = {}
    place_id = g.get("place_id") or None
    if place_id:
        place = _place(conn, place_id)
        if not place:
            raise ApiError(400, "bad_place", "Такого места нет в каталоге — выберите «Моего зала нет в списке».")
        out.update(place_id=place_id, name=place["name"], address=place.get("address") or _text(g.get("address"), "Адрес", 3, 200),
                   type=CATEGORIES[place["category"]], lat=place["lat"], lon=place["lon"])
    else:
        category = g.get("category")
        if category not in CATEGORIES:
            raise ApiError(400, "bad_gym", "Категория: фитнес, йога или пилатес.")
        out.update(place_id=None, name=_text(g.get("name"), "Название зала", 2, 80), address=_text(g.get("address"), "Адрес", 3, 200),
                   type=CATEGORIES[category], lat=None, lon=None)
    if g.get("district") not in DISTRICTS:
        raise ApiError(400, "bad_gym", "Выберите район.")
    out["district"] = g["district"]
    out["capacity"] = _int(g.get("capacity"), "Вместимость, человек одновременно", 1, 2000)
    open_hour = _int(g.get("open_hour"), "Открывается в", OPEN_FROM, CLOSE_TO - 1)
    close_at = _int(g.get("close_hour"), "Закрывается в", OPEN_FROM + 1, CLOSE_TO)
    if close_at <= open_hour:
        raise ApiError(400, "bad_gym", "Зал должен закрываться позже, чем открывается.")
    out["open_hour"], out["close_hour"] = open_hour, close_at - 1   # в базе — начало последнего часа
    out["memberships"] = _memberships(g.get("memberships"))
    return out


def validate_prices(g) -> dict:
    g = g if isinstance(g, dict) else {}
    price_min = _int(g.get("price_min"), "Минимальная цена визита, сом", 50, 100_000)
    price_max = _int(g.get("price_max"), "Максимальная цена визита, сом", 50, 100_000)
    if price_max < price_min:
        raise ApiError(400, "bad_gym", "Максимальная цена не может быть меньше минимальной.")
    return {"price_min": price_min, "price_max": price_max}


def validate_legal(g) -> dict:
    g = g if isinstance(g, dict) else {}
    inn = re.sub(r"\s", "", g.get("inn") or "") if isinstance(g.get("inn"), str) else ""
    if not re.fullmatch(r"\d{10,14}", inn):
        raise ApiError(400, "bad_gym", "ИНН — 10–14 цифр.")
    return {"org_name": _text(g.get("org_name"), "Организация или ИП", 2, 120), "inn": inn,
            "license_no": _text(g.get("license_no"), "Номер лицензии или свидетельства", 1, 60, required=False)}


def validate_gym(conn, g, now: datetime) -> dict:
    data = validate_profile(conn, g)
    data.update(validate_prices(g))
    data["legal"] = validate_legal(g.get("legal") if isinstance(g, dict) else None)
    if data["place_id"]:
        taken = conn.execute("SELECT 1 FROM gyms WHERE place_id = %s AND status IN ('pending', 'approved')",
                             (data["place_id"],)).fetchone()
        if taken:
            raise ApiError(409, "place_taken", "Это место уже подключено или на проверке. Напишите нам, если это ваш зал.")
    return data


def _similar_example(conn, gym_type: str, gym_class: str) -> str | None:
    """Прогноз для нового зала — по похожему примеру: тот же вид и класс → тот же вид → тот же класс → первый."""
    rows = conn.execute("SELECT id, type, class FROM gyms WHERE is_demo AND forecast_from IS NULL ORDER BY id").fetchall()
    for match in (lambda r: r["type"] == gym_type and r["class"] == gym_class, lambda r: r["type"] == gym_type,
                  lambda r: r["class"] == gym_class, lambda r: True):
        for r in rows:
            if match(r):
                return r["id"]
    return None


def create_gym(conn, owner_id, d: dict, now: datetime) -> str:
    gym_id = "gym-" + secrets.token_hex(3)
    gym_class = class_by_price(d["price_max"])
    max_our = max(2, round(d["capacity"] * 0.2))   # как у примеров: 20% вместимости, минимум 2 (SPEC §5)
    conn.execute(
        """INSERT INTO gyms (id, name, district, class, type, capacity, monthly_som, price_min, price_max,
                             max_our_per_hour, closed_hours, default_price_min, default_price_max, default_max_our,
                             open_hour, close_hour, is_demo, source, owner_id, status, forecast_from, address, place_id,
                             memberships, lat, lon, created_at)
           VALUES (%s, %s, %s, %s, %s, %s, NULL, %s, %s, %s, '{}', %s, %s, %s, %s, %s, false, 'partner', %s, 'pending',
                   %s, %s, %s, %s, %s, %s, %s)""",
        (gym_id, d["name"], d["district"], gym_class, d["type"], d["capacity"], d["price_min"], d["price_max"], max_our,
         d["price_min"], d["price_max"], max_our, d["open_hour"], d["close_hour"], owner_id,
         _similar_example(conn, d["type"], gym_class), d["address"], d["place_id"], Jsonb(d["memberships"]),
         d["lat"], d["lon"], now))
    legal = d["legal"]
    conn.execute("INSERT INTO gym_legal (gym_id, org_name, inn, license_no) VALUES (%s, %s, %s, %s)",
                 (gym_id, legal["org_name"], legal["inn"], legal["license_no"]))
    return gym_id


def owned_gym(conn, user: dict) -> dict:
    row = conn.execute("SELECT * FROM gyms WHERE owner_id = %s AND status <> 'closed' ORDER BY created_at LIMIT 1",
                       (user["id"],)).fetchone()
    if not row:
        raise ApiError(404, "no_gym", "У этого аккаунта нет зала.")
    return row


def update_gym(conn, user: dict, body: dict) -> dict:
    """«Настройки» зала: данные зала и юридические данные (цены и места — отдельно, PUT …/settings)."""
    gym = owned_gym(conn, user)
    body = body if isinstance(body, dict) else {}
    d = validate_profile(conn, {**body, "place_id": gym["place_id"]} if gym["place_id"] else body)
    conn.execute(
        """UPDATE gyms SET name = %s, address = %s, type = %s, district = %s, capacity = %s, open_hour = %s,
                  close_hour = %s, memberships = %s WHERE id = %s""",
        (d["name"], d["address"], d["type"], d["district"], d["capacity"], d["open_hour"], d["close_hour"],
         Jsonb(d["memberships"]), gym["id"]))
    if "legal" in body:
        legal = validate_legal(body["legal"])
        conn.execute("UPDATE gym_legal SET org_name = %s, inn = %s, license_no = %s WHERE gym_id = %s",
                     (legal["org_name"], legal["inn"], legal["license_no"], gym["id"]))
    return {"ok": True}


def save_document(conn, user: dict, data: bytes, now: datetime) -> dict:
    """Фото или PDF документа: только JPG, PNG, PDF до 5 МБ. Файл — в runtime/uploads/<зал>/, в git и в API не попадает."""
    gym = owned_gym(conn, user)
    if not data:
        raise ApiError(400, "bad_file", "Файл пустой.")
    if len(data) > settings.UPLOAD_MAX_BYTES:
        raise ApiError(413, "too_big", "Файл больше 5 МБ.")
    ext = next((e for magic, (e, _) in DOC_TYPES.items() if data.startswith(magic)), None)
    if not ext:
        raise ApiError(400, "bad_file", "Можно только JPG, PNG или PDF.")
    folder = settings.UPLOADS_DIR / gym["id"]
    folder.mkdir(parents=True, exist_ok=True)
    old = conn.execute("SELECT doc_file FROM gym_legal WHERE gym_id = %s", (gym["id"],)).fetchone()
    name = f"doc_{now:%Y%m%d_%H%M%S}_{secrets.token_hex(4)}.{ext}"
    (folder / name).write_bytes(data)
    conn.execute("UPDATE gym_legal SET doc_file = %s, doc_uploaded_at = %s WHERE gym_id = %s",
                 (f"{gym['id']}/{name}", now, gym["id"]))
    if old and old["doc_file"]:
        (settings.UPLOADS_DIR / old["doc_file"]).unlink(missing_ok=True)
    return {"ok": True, "uploaded_at": now.isoformat()}


def close_gyms_of(conn, user_id) -> None:
    """Владелец удалил аккаунт: зал больше не виден клиентам, фото документа удаляем."""
    for g in conn.execute("SELECT id FROM gyms WHERE owner_id = %s", (user_id,)).fetchall():
        legal = conn.execute("SELECT doc_file FROM gym_legal WHERE gym_id = %s", (g["id"],)).fetchone()
        if legal and legal["doc_file"]:
            (settings.UPLOADS_DIR / legal["doc_file"]).unlink(missing_ok=True)
            conn.execute("UPDATE gym_legal SET doc_file = NULL WHERE gym_id = %s", (g["id"],))
    conn.execute("UPDATE gyms SET status = 'closed' WHERE owner_id = %s AND NOT is_demo", (user_id,))


def legal_out(conn, gym_id: str) -> dict | None:
    row = conn.execute("SELECT * FROM gym_legal WHERE gym_id = %s", (gym_id,)).fetchone()
    if not row:
        return None
    return {"org_name": row["org_name"], "inn": row["inn"], "license_no": row["license_no"],
            "has_document": bool(row["doc_file"]),
            "doc_uploaded_at": row["doc_uploaded_at"].isoformat() if row["doc_uploaded_at"] else None}


# ---------- Команда: проверка новых залов (manage.py) ----------

def list_gyms(conn, status: str | None = None) -> list[dict]:
    sql = """SELECT g.id, g.name, g.status, g.district, g.type, g.capacity, g.price_min, g.price_max, g.address,
                    g.place_id, g.created_at, l.org_name, l.inn, l.license_no, l.doc_file,
                    u.first_name, u.last_name, u.phone, u.email
               FROM gyms g LEFT JOIN gym_legal l ON l.gym_id = g.id LEFT JOIN users u ON u.id = g.owner_id
              WHERE NOT g.is_demo""" + (" AND g.status = %s" if status else "") + " ORDER BY g.created_at"
    return conn.execute(sql, (status,) if status else ()).fetchall()


def set_status(conn, gym_id: str, status: str) -> dict:
    row = conn.execute("UPDATE gyms SET status = %s WHERE id = %s AND NOT is_demo RETURNING id, name, status",
                       (status, gym_id)).fetchone()
    if not row:
        raise ApiError(404, "no_gym", f"Зала {gym_id} нет (или это пример).")
    return row


def doc_path(row: dict) -> Path | None:
    return settings.UPLOADS_DIR / row["doc_file"] if row.get("doc_file") else None
