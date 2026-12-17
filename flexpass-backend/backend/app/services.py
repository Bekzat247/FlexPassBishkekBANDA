"""Логика FlexPass на сервере: брони, отмены, неявки, кабинет зала, выплаты, карта, инвесторы.
Аккаунты и вход — auth.py; данные зала, который зарегистрировался сам, — gym_owner.py.

Правила денег — те же, что на сайте (docs/SPEC.md §2–§4, pricing.py = src/lib/pricing.js).
Все функции получают соединение conn и работают внутри одной транзакции запроса.
"""
import math
import secrets
from datetime import date, datetime, timedelta

from . import pricing as P
from .timeutil import BISHKEK, minutes_until, monday_of

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # без похожих 0/O и 1/I
STATUS_RU = {"pending": "ожидает", "arrived": "пришёл", "cancelled": "отменена",
             "late_cancel": "поздняя отмена", "no_show": "не пришёл"}
PAYOUT_STATUSES = ("arrived", "no_show", "late_cancel")


class ApiError(Exception):
    """Ошибка для человека: status — HTTP-код, code — короткий ключ, message — текст по-русски."""

    def __init__(self, status: int, code: str, message: str, **extra):
        super().__init__(message)
        self.status, self.code, self.message, self.extra = status, code, message, extra


# ---------- Общее ----------

def _iso(value):
    if isinstance(value, datetime):
        return value.astimezone(BISHKEK).isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return value


def booking_out(b: dict) -> dict:
    """Бронь в том виде, в каком её ждёт сайт (как в localStorage демо-режима)."""
    return {
        "code": b["code"], "gym_id": b["gym_id"], "date": b["day"].isoformat(), "hour": b["hour"],
        "price": b["price"], "status": b["status"], "refund": b["refund"],
        "created_at": _iso(b["created_at"]), "checked_in_at": _iso(b.get("checked_in_at")),
        "cancelled_at": _iso(b.get("cancelled_at")), "is_synthetic": b.get("is_synthetic", False),
    }


def _now_bishkek(now: datetime) -> datetime:
    return now.astimezone(BISHKEK)


def settle_no_shows(conn, now: datetime) -> int:
    """Неявки: бронь «ожидает», а её час уже прошёл → «не пришёл», клиенту возвращаем 50%."""
    now = _now_bishkek(now)
    today = now.date()
    rows = conn.execute(
        """UPDATE bookings
              SET status = 'no_show', settled_at = %s, refund = floor(price * %s + 0.5)::int
            WHERE status = 'pending' AND (day < %s OR (day = %s AND hour < %s))
        RETURNING code, client_id, refund""",
        (now, P.NO_SHOW_REFUND, today, today, now.hour),
    ).fetchall()
    for r in rows:
        if r["client_id"]:
            conn.execute("UPDATE users SET balance = balance + %s WHERE id = %s", (r["refund"], r["client_id"]))
            conn.execute(
                "INSERT INTO balance_tx (client_id, amount, kind, booking_code) VALUES (%s, %s, 'no_show_refund', %s)",
                (r["client_id"], r["refund"], r["code"]),
            )
    return len(rows)


def _gym(conn, gym_id: str, lock: bool = False, public: bool = False) -> dict:
    """Зал по id. public=True — только залы, которые видят клиенты (одобренные командой)."""
    row = conn.execute("SELECT * FROM gyms WHERE id = %s" + (" FOR UPDATE" if lock else ""), (gym_id,)).fetchone()
    if not row or (public and row["status"] != "approved"):
        raise ApiError(404, "no_gym", "Такого зала нет.")
    return row


def gym_out(g: dict) -> dict:
    """Зал для сайта. Цены и места — значения по умолчанию; текущие настройки зала — в /api/state."""
    return {
        "id": g["id"], "name": g["name"], "district": g["district"], "class": g["class"], "type": g["type"],
        "capacity": g["capacity"], "monthly_som": g["monthly_som"],
        "price_min": g["default_price_min"], "price_max": g["default_price_max"],
        "max_our_per_hour": g["default_max_our"], "closed_hours": [],
        "open_hour": g["open_hour"], "close_hour": g["close_hour"], "is_demo": g["is_demo"], "source": g["source"],
        "status": g["status"], "address": g["address"], "place_id": g["place_id"], "lat": g["lat"], "lon": g["lon"],
        "memberships": g["memberships"] or [], "forecast_from": g["forecast_from"],
    }


def settings_out(g: dict) -> dict:
    return {"price_min": g["price_min"], "price_max": g["price_max"],
            "max_our_per_hour": g["max_our_per_hour"], "closed_hours": list(g["closed_hours"] or [])}


def _meta(conn, key: str, default=None):
    row = conn.execute("SELECT value FROM meta WHERE key = %s", (key,)).fetchone()
    return row["value"] if row else default


def _people_now(conn, gym_id: str) -> dict | None:
    return conn.execute("SELECT n, updated_at FROM people_now WHERE gym_id = %s", (gym_id,)).fetchone()


def _forecast_id(conn, gym_id: str) -> str:
    """Чей прогноз брать: у нового зала своей истории нет — берём похожий пример (forecast_from), с пометкой на сайте."""
    row = conn.execute("SELECT coalesce(forecast_from, id) AS f FROM gyms WHERE id = %s", (gym_id,)).fetchone()
    return row["f"] if row else gym_id


def _day_preds(conn, gym_id: str, day: date) -> list[float] | None:
    rows = conn.execute("SELECT hour, load_pred FROM forecasts WHERE gym_id = %s AND day = %s ORDER BY hour",
                        (_forecast_id(conn, gym_id), day)).fetchall()
    if len(rows) != len(P.HOURS):
        return None
    return [float(r["load_pred"]) for r in rows]


def _booked(conn, gym_id: str, day: date, hour: int) -> int:
    return conn.execute(
        "SELECT count(*) AS n FROM bookings WHERE gym_id = %s AND day = %s AND hour = %s "
        "AND status NOT IN ('cancelled', 'late_cancel')", (gym_id, day, hour)).fetchone()["n"]


# ---------- Сайт: залы, прогноз, состояние ----------

def visible_gyms(conn, viewer: dict | None = None) -> list[dict]:
    """Залы, которые видит человек: одобренные — все; свой зал «на проверке» — только его владелец."""
    owner = viewer["id"] if viewer and viewer["role"] == "gym" else None
    return conn.execute("SELECT * FROM gyms WHERE status = 'approved' OR (owner_id = %s AND status = 'pending') "
                        "ORDER BY is_demo DESC, id", (owner,)).fetchall()


def site(conn, viewer: dict | None = None) -> dict:
    gyms = visible_gyms(conn, viewer)
    rows = conn.execute("SELECT gym_id, day, hour, load_pred, load_actual FROM forecasts ORDER BY gym_id, day, hour").fetchall()
    days = sorted({r["day"].isoformat() for r in rows})
    by_gym: dict = {}
    for r in rows:
        d = by_gym.setdefault(r["gym_id"], {}).setdefault(r["day"].isoformat(), {"load_pred": [], "actual": []})
        d["load_pred"].append(round(float(r["load_pred"]), 3))
        d["actual"].append(None if r["load_actual"] is None else round(float(r["load_actual"]), 3))
    for days_of in by_gym.values():
        for d in days_of.values():
            actual = d.pop("actual")
            if any(x is not None for x in actual):
                d["load_actual_sofar"] = actual
    for g in gyms:  # новый зал: прогноз похожего примера (своей истории нет)
        if g["forecast_from"] and g["forecast_from"] in by_gym:
            by_gym[g["id"]] = {day: {"load_pred": d["load_pred"]} for day, d in by_gym[g["forecast_from"]].items()}
    shown = {g["id"] for g in gyms}
    by_gym = {k: v for k, v in by_gym.items() if k in shown}
    return {
        "gyms": [gym_out(g) for g in gyms],
        "forecast": {
            "source": _meta(conn, "forecast_source", "synthetic"),
            "generated_at": _meta(conn, "forecast_generated_at"),
            "timezone": "Asia/Bishkek", "days": days, "hours": P.HOURS, "gyms": by_gym,
        },
    }


def public_state(conn, now: datetime, viewer: dict | None = None) -> dict:
    """Что видят все: настройки залов, «сейчас в зале», занятые места (без кодов, цен и клиентов)."""
    settle_no_shows(conn, now)
    today = _now_bishkek(now).date()
    gyms = visible_gyms(conn, viewer)
    shown = {g["id"] for g in gyms}
    people = [p for p in conn.execute("SELECT gym_id, n, updated_at FROM people_now").fetchall() if p["gym_id"] in shown]
    slots = conn.execute(
        """SELECT gym_id, day, hour, status FROM bookings
            WHERE day BETWEEN %s AND %s AND status NOT IN ('cancelled', 'late_cancel')
            ORDER BY gym_id, day, hour""",
        (today - timedelta(days=1), today + timedelta(days=1)),
    ).fetchall()
    return {
        "now": _iso(now),
        "settings": {g["id"]: settings_out(g) for g in gyms},
        "people_now": {p["gym_id"]: {"n": p["n"], "updated_at": _iso(p["updated_at"])} for p in people},
        "slots": [{"gym_id": s["gym_id"], "date": s["day"].isoformat(), "hour": s["hour"], "status": s["status"]}
                  for s in slots if s["gym_id"] in shown],
    }


# ---------- Клиент ----------

def me(conn, user: dict, now: datetime) -> dict:
    """Аккаунт после входа: клиенту — баланс, тариф и брони; залу — его зал."""
    from .auth import user_out
    settle_no_shows(conn, now)
    fresh = conn.execute("SELECT * FROM users WHERE id = %s", (user["id"],)).fetchone()
    out = {"user": user_out(fresh)}
    if fresh["role"] == "client":
        rows = conn.execute("SELECT * FROM bookings WHERE client_id = %s ORDER BY day, hour, created_at",
                            (fresh["id"],)).fetchall()
        out.update(balance=fresh["balance"], tariff=fresh["tariff"], bookings=[booking_out(b) for b in rows])
    else:
        gym = conn.execute("SELECT * FROM gyms WHERE owner_id = %s AND status <> 'closed' ORDER BY created_at LIMIT 1",
                           (fresh["id"],)).fetchone()
        out["gym"] = gym_out(gym) if gym else None
    return out


def choose_tariff(conn, client: dict, tariff_id: str) -> dict:
    """Без оплаты можно только вернуться на «Без тарифа». Пакет (Старт, Актив, Премиум) подключается
    оплатой: POST /api/payments с tariff — тариф и бонус приходят, когда платёж «оплачен»."""
    if tariff_id not in P.TARIFFS:
        raise ApiError(400, "bad_tariff", "Такого тарифа нет.")
    if P.TARIFFS[tariff_id]["pay"]:
        raise ApiError(402, "pay_first", "Пакет подключается оплатой: «Пополнить» → пакет → «Перейти к оплате».")
    conn.execute("UPDATE users SET tariff = %s WHERE id = %s", (tariff_id, client["id"]))
    return {"ok": True, "credit": 0}


def _new_code(conn) -> str:
    while True:
        code = "FP-" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(4))
        if not conn.execute("SELECT 1 FROM bookings WHERE code = %s", (code,)).fetchone():
            return code


def quote(conn, gym: dict, day: date, hour: int, now: datetime) -> dict:
    """Цена и доступность часа — так же, как на сайте (client/logic.js → slot)."""
    now = _now_bishkek(now)
    today = now.date()
    if day not in (today, today + timedelta(days=1)):
        raise ApiError(400, "bad_day", "Бронировать можно на сегодня и завтра.")
    if hour not in P.HOURS:
        raise ApiError(400, "bad_hour", "Бронь — на час, который начинается с 07:00 до 22:00.")
    closed = list(gym["closed_hours"] or []) + [h for h in P.HOURS if h < gym["open_hour"] or h > gym["close_hour"]]
    preds = _day_preds(conn, gym["id"], day)
    if preds is None:
        raise ApiError(409, "no_forecast", "На этот день ещё нет прогноза. Обновите модель (manage.py refresh-model).")
    if day == today and hour < now.hour:
        return {"open": False, "reason": "past", "price": None, "L": preds[P.HOURS.index(hour)], "source": "ai"}
    if day == today and hour == now.hour:
        load = P.current_load(gym["capacity"], hour, preds, _people_now(conn, gym["id"]), now)
    else:
        load = {"L": preds[P.HOURS.index(hour)], "source": "ai", "minutes_ago": None}
    reason = P.close_reason(load["L"], hour, closed, gym["max_our_per_hour"],
                            _booked(conn, gym["id"], day, hour))
    price = P.visit_price(load["L"], gym["price_min"], gym["price_max"])
    return {"open": reason is None, "reason": reason, "price": price, "L": load["L"], "source": load["source"]}


def book(conn, client: dict, gym_id: str, day: date, hour: int, expected_price: int | None, now: datetime) -> dict:
    settle_no_shows(conn, now)
    gym = _gym(conn, gym_id, lock=True, public=True)  # блокируем зал: две брони одного часа не пройдут квоту вместе
    client = conn.execute("SELECT * FROM users WHERE id = %s FOR UPDATE", (client["id"],)).fetchone()
    q = quote(conn, gym, day, hour, now)
    if not q["open"]:
        raise ApiError(409, "closed", f"Этот час купить нельзя: {P.REASON_TEXT[q['reason']]}.", reason=q["reason"])
    tariff = P.TARIFFS.get(client["tariff"], P.TARIFFS["none"])
    if gym["class"] not in tariff["classes"]:
        raise ApiError(409, "tariff", f"Тариф «{tariff['name']}» не включает этот класс залов.")
    price = q["price"]
    if expected_price is not None and expected_price != price:
        raise ApiError(409, "price_changed", f"Цена изменилась, пока вы выбирали: теперь {price} сом.", price=price)
    if client["balance"] < price:
        raise ApiError(402, "balance", f"Не хватает {price - client['balance']} сом. Нажмите «Пополнить».",
                       need=price - client["balance"])
    code = _new_code(conn)
    row = conn.execute(
        """INSERT INTO bookings (code, gym_id, client_id, day, hour, price, status, created_at)
           VALUES (%s, %s, %s, %s, %s, %s, 'pending', %s) RETURNING *""",
        (code, gym_id, client["id"], day, hour, price, now),
    ).fetchone()
    conn.execute("UPDATE users SET balance = balance - %s WHERE id = %s", (price, client["id"]))
    conn.execute("INSERT INTO balance_tx (client_id, amount, kind, booking_code) VALUES (%s, %s, 'booking', %s)",
                 (client["id"], -price, code))
    return booking_out(row)


def cancel(conn, client: dict, code: str, now: datetime) -> dict:
    settle_no_shows(conn, now)
    b = conn.execute("SELECT * FROM bookings WHERE code = %s FOR UPDATE", (code,)).fetchone()
    if not b or b["client_id"] != client["id"]:
        raise ApiError(404, "no_booking", "Такой брони нет.")
    if b["status"] != "pending":
        raise ApiError(409, "not_pending", f"Бронь уже в статусе «{STATUS_RU[b['status']]}».")
    terms = P.cancel_terms(b["price"], minutes_until(b["day"], b["hour"], now))
    if terms is None:
        raise ApiError(409, "started", "Час уже начался — отменить нельзя.")
    status = "late_cancel" if terms["late"] else "cancelled"
    row = conn.execute(
        "UPDATE bookings SET status = %s, refund = %s, cancelled_at = %s WHERE code = %s RETURNING *",
        (status, terms["refund"], now, code),
    ).fetchone()
    conn.execute("UPDATE users SET balance = balance + %s WHERE id = %s", (terms["refund"], client["id"]))
    conn.execute("INSERT INTO balance_tx (client_id, amount, kind, booking_code) VALUES (%s, %s, 'refund', %s)",
                 (client["id"], terms["refund"], code))
    return {"refund": terms["refund"], "late": terms["late"], "booking": booking_out(row)}


# ---------- Кабинет зала ----------

def gym_bookings(conn, gym_id: str, now: datetime, preview: bool = False) -> list[dict]:
    """Брони зала. Владелец видит клиента как «Айбек Т.» (без телефона и email).
    preview — пример кабинета без входа: коды настоящих броней скрыты, имён нет."""
    from .auth import short_name
    settle_no_shows(conn, now)
    rows = conn.execute(
        """SELECT b.*, u.first_name, u.last_name FROM bookings b LEFT JOIN users u ON u.id = b.client_id
            WHERE b.gym_id = %s ORDER BY b.day, b.hour, b.code""", (gym_id,)).fetchall()
    out = []
    for i, b in enumerate(rows):
        item = booking_out(b)
        if b["is_synthetic"]:
            item["client"] = "синтетика"
        elif preview:
            item.update(code="FP-••••", key=f"hidden-{i}", client="клиент")
        else:
            item["client"] = short_name(b["first_name"], b["last_name"])
        out.append(item)
    return out


def check_in(conn, gym_id: str, code: str, now: datetime) -> dict:
    settle_no_shows(conn, now)
    code = (code or "").strip().upper()
    b = conn.execute("SELECT * FROM bookings WHERE code = %s FOR UPDATE", (code,)).fetchone()
    if not b or b["gym_id"] != gym_id:
        raise ApiError(404, "no_booking", f"Брони {code} в этом зале нет.")
    if b["status"] != "pending":
        raise ApiError(409, "not_pending", f"Бронь {code} уже в статусе «{STATUS_RU[b['status']]}».")
    if b["day"] != _now_bishkek(now).date():
        raise ApiError(409, "not_today", f"Бронь {code} на {b['day'].isoformat()}, а не на сегодня.")
    conn.execute("UPDATE bookings SET status = 'arrived', checked_in_at = %s WHERE code = %s", (now, code))
    return {"code": code, "gym_id": gym_id, "price": b["price"], "share": P.gym_share(b["price"]), "at": _iso(now)}


def set_people(conn, gym_id: str, n, now: datetime) -> dict:
    gym = _gym(conn, gym_id)
    if not isinstance(n, int) or n < 0 or n > gym["capacity"] * 3:
        raise ApiError(400, "bad_people", f"Людей в зале — целое число от 0 до {gym['capacity'] * 3}.", max=gym["capacity"] * 3)
    conn.execute(
        """INSERT INTO people_now (gym_id, n, updated_at) VALUES (%s, %s, %s)
           ON CONFLICT (gym_id) DO UPDATE SET n = EXCLUDED.n, updated_at = EXCLUDED.updated_at""",
        (gym_id, n, now),
    )
    return {"n": n, "updated_at": _iso(now)}


def validate_settings(s: dict) -> dict:
    """Те же проверки, что validateSettings в src/components/admin/logic.js."""
    try:
        price_min, price_max, max_our = int(s["price_min"]), int(s["price_max"]), int(s["max_our_per_hour"])
    except (KeyError, TypeError, ValueError):
        raise ApiError(400, "bad_settings", "Укажите минимальную и максимальную цену и места в час.")
    closed = s.get("closed_hours") or []
    if price_min <= 0:
        raise ApiError(400, "bad_settings", "Минимальная цена должна быть больше 0.")
    if price_max < price_min:
        raise ApiError(400, "bad_settings", "Максимальная цена не может быть меньше минимальной.")
    if price_max > 100_000:
        raise ApiError(400, "bad_settings", "Максимальная цена — не больше 100 000 сом.")
    if max_our < 0 or max_our > 1000:
        raise ApiError(400, "bad_settings", "Мест в час — целое число, 0 или больше.")
    if not all(isinstance(h, int) and h in P.HOURS for h in closed):
        raise ApiError(400, "bad_settings", "Закрытые часы — от 07 до 22.")
    return {"price_min": price_min, "price_max": price_max, "max_our_per_hour": max_our,
            "closed_hours": sorted(set(closed))}


def save_settings(conn, gym_id: str, s: dict) -> dict:
    _gym(conn, gym_id)
    v = validate_settings(s)
    row = conn.execute(
        """UPDATE gyms SET price_min = %s, price_max = %s, max_our_per_hour = %s, closed_hours = %s
            WHERE id = %s RETURNING *""",
        (v["price_min"], v["price_max"], v["max_our_per_hour"], v["closed_hours"], gym_id),
    ).fetchone()
    return settings_out(row)


def reset_settings(conn, gym_id: str) -> dict:
    _gym(conn, gym_id)
    row = conn.execute(
        """UPDATE gyms SET price_min = default_price_min, price_max = default_price_max,
                  max_our_per_hour = default_max_our, closed_hours = '{}' WHERE id = %s RETURNING *""",
        (gym_id,),
    ).fetchone()
    return settings_out(row)


# ---------- Деньги зала и выплаты ----------

def _payout_rows(conn, gym_id: str, start: date, end: date) -> list[dict]:
    rows = conn.execute(
        """SELECT code, day, hour, price, status, refund, is_synthetic FROM bookings
            WHERE gym_id = %s AND day BETWEEN %s AND %s AND status = ANY(%s)
            ORDER BY day, hour, code""",
        (gym_id, start, end, list(PAYOUT_STATUSES)),
    ).fetchall()
    out = []
    for r in rows:
        kept = r["price"] - r["refund"] if r["status"] in ("no_show", "late_cancel") else r["price"]
        share = P.gym_share(kept)
        out.append({"code": r["code"], "date": r["day"].isoformat(), "hour": r["hour"], "price": r["price"],
                    "status": r["status"], "status_ru": STATUS_RU[r["status"]], "kept": kept, "share": share,
                    "fee": kept - share, "is_synthetic": r["is_synthetic"]})
    return out


def payout_week(conn, gym_id: str, any_day: date, now: datetime) -> dict:
    settle_no_shows(conn, now)
    _gym(conn, gym_id)
    start = monday_of(any_day)
    end = start + timedelta(days=6)
    rows = _payout_rows(conn, gym_id, start, end)
    closed = start + timedelta(days=7) <= monday_of(_now_bishkek(now).date())
    total = lambda key: sum(r[key] for r in rows)  # noqa: E731
    return {
        "gym_id": gym_id, "from": start.isoformat(), "to": end.isoformat(), "rows": rows,
        "price": total("price"), "kept": total("kept"), "share": total("share"), "fee": total("fee"),
        "visits": sum(1 for r in rows if r["status"] == "arrived"),
        "status": "paid" if closed else "pending",
        "pay_date": (start + timedelta(days=7)).isoformat(),
        "has_synthetic": any(r["is_synthetic"] for r in rows),
    }


def payout_csv(week: dict) -> str:
    """CSV как на сайте: разделитель «;», BOM — Excel с русскими настройками откроет без кракозябр."""
    lines = [["код", "дата", "час", "цена брони", "статус", "в расчёт", "залу", "комиссия"]]
    lines += [[r["code"], r["date"], f"{r['hour']:02d}:00", r["price"], r["status_ru"], r["kept"], r["share"], r["fee"]]
              for r in week["rows"]]
    lines.append(["итого", "", "", week["price"], "", week["kept"], week["share"], week["fee"]])
    return "﻿" + "\r\n".join(";".join(str(x) for x in line) for line in lines)


def close_weeks(conn, now: datetime) -> int:
    """Записать в payouts все закрытые недели (до текущего понедельника), которых там ещё нет."""
    this_monday = monday_of(_now_bishkek(now).date())
    first = conn.execute("SELECT min(day) AS d FROM bookings").fetchone()["d"]
    if not first:
        return 0
    count = 0
    for gym in conn.execute("SELECT id FROM gyms WHERE status IN ('approved', 'pending')").fetchall():
        week = monday_of(first)
        while week < this_monday:
            exists = conn.execute("SELECT 1 FROM payouts WHERE gym_id = %s AND week_start = %s",
                                  (gym["id"], week)).fetchone()
            if not exists:
                w = payout_week(conn, gym["id"], week, now)
                if w["rows"]:
                    conn.execute(
                        """INSERT INTO payouts (gym_id, week_start, visits, gross, kept, gym_share, commission,
                                                status, paid_at, is_synthetic)
                           VALUES (%s, %s, %s, %s, %s, %s, %s, 'paid', %s, %s)""",
                        (gym["id"], week, w["visits"], w["price"], w["kept"], w["share"], w["fee"],
                         week + timedelta(days=7), w["has_synthetic"]),
                    )
                    count += 1
            week += timedelta(days=7)
    return count


def payout_history(conn, gym_id: str, now: datetime) -> list[dict]:
    close_weeks(conn, now)
    rows = conn.execute("SELECT * FROM payouts WHERE gym_id = %s ORDER BY week_start DESC LIMIT 8", (gym_id,)).fetchall()
    cur = payout_week(conn, gym_id, _now_bishkek(now).date(), now)
    out = [{"from": cur["from"], "to": cur["to"], "visits": cur["visits"], "gross": cur["price"], "kept": cur["kept"],
            "share": cur["share"], "fee": cur["fee"], "status": "pending", "pay_date": cur["pay_date"],
            "is_synthetic": cur["has_synthetic"]}]
    out += [{"from": r["week_start"].isoformat(), "to": (r["week_start"] + timedelta(days=6)).isoformat(),
             "visits": r["visits"], "gross": r["gross"], "kept": r["kept"], "share": r["gym_share"],
             "fee": r["commission"], "status": r["status"], "pay_date": _iso(r["paid_at"]),
             "is_synthetic": r["is_synthetic"]} for r in rows]
    return out


def dashboard(conn, gym_id: str, now: datetime) -> dict:
    """Сводка кабинета зала одним запросом (для интеграций и проверки; сайт считает то же сам)."""
    settle_no_shows(conn, now)
    nb = _now_bishkek(now)
    gym = _gym(conn, gym_id)
    today = nb.date()
    preds = _day_preds(conn, gym_id, today)
    people = _people_now(conn, gym_id)
    occupancy = None
    if preds and nb.hour in P.HOURS:
        load = P.current_load(gym["capacity"], nb.hour, preds, people, now)
        occupancy = {"L": load["L"], "people": round(load["L"] * gym["capacity"]), "source": load["source"],
                     "minutes_ago": load["minutes_ago"]}
    month_start = today.replace(day=1)
    money = _payout_rows(conn, gym_id, month_start, today)
    revenue = {
        "today": {"kept": sum(r["kept"] for r in money if r["date"] == today.isoformat()),
                  "share": sum(r["share"] for r in money if r["date"] == today.isoformat())},
        "month": {"kept": sum(r["kept"] for r in money), "share": sum(r["share"] for r in money),
                  "fee": sum(r["fee"] for r in money), "visits": sum(1 for r in money if r["status"] == "arrived")},
    }
    week_rows = conn.execute(
        "SELECT day, hour, load_pred FROM forecasts WHERE gym_id = %s AND day >= %s ORDER BY day, hour",
        (_forecast_id(conn, gym_id), today)).fetchall()
    week: dict = {}
    for r in week_rows:
        week.setdefault(r["day"].isoformat(), []).append(round(float(r["load_pred"]), 3))
    return {"gym": gym_out(gym), "settings": settings_out(gym), "occupancy_now": occupancy,
            "revenue": revenue, "forecast_week": week, "payouts": payout_history(conn, gym_id, now)}


# ---------- Карта ----------

PLACE_FIELDS = ("id", "osm", "name", "category", "address", "phone", "website", "instagram", "opening_hours",
                "lat", "lon", "source", "source_url")


def places(conn) -> dict:
    """Каталог настоящих мест — только факты, без цифр. gym_id — у места, которое подключилось к FlexPass
    (зал зарегистрирован с этим местом и одобрен командой): его цифры — в /api/site, как у любого зала."""
    rows = conn.execute("SELECT * FROM places ORDER BY name").fetchall()
    connected = {r["place_id"]: r["id"] for r in conn.execute(
        "SELECT id, place_id FROM gyms WHERE status = 'approved' AND place_id IS NOT NULL").fetchall()}
    fetched = max((r["fetched_at"] for r in rows if r["fetched_at"]), default=None)
    return {
        "source": "OpenStreetMap", "license": "ODbL — © OpenStreetMap contributors",
        "license_url": "https://www.openstreetmap.org/copyright", "fetched_at": _iso(fetched),
        "places": [{**{k: r[k] for k in PLACE_FIELDS}, "gym_id": connected.get(r["id"])} for r in rows],
    }
