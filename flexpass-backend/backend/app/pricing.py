"""Формула цены и правила денег — копия src/lib/pricing.js и чисел из src/lib/config.js.

Если меняете число здесь, поменяйте его и в config.js (и наоборот).
tests/test_pricing.py проверяет те же случаи, что и src/lib/pricing.test.js.
"""
import math

COMMISSION = 0.20         # комиссия сервиса, её видит только зал
LOW_LOAD = 0.30           # загрузка ниже — минимальная цена зала
HIGH_LOAD = 0.85          # загрузка выше — максимальная цена, «мест мало»
CLOSE_AT = 0.95           # загрузка выше — продажа закрыта
ROUND_TO = 10             # округление цены, сом
FRESH_MINUTES = 60        # «сейчас в зале N» действует 60 минут, потом снова прогноз AI

HOURS = list(range(7, 23))        # 07:00 … 22:00
DAY_HOURS = list(range(11, 18))   # «дневные» часы 11–17

CANCEL_FREE_MINUTES = 60   # за 60 минут и раньше — 100% на баланс
LATE_CANCEL_REFUND = 0.5   # позже, но до начала часа — 50%
NO_SHOW_REFUND = 0.5       # не пришёл и не отменил — 50% (решение команды 15.12)
START_BALANCE = 1500       # стартовый демо-баланс клиента

# Тарифы: платишь pay, на баланс приходит pay × (1 + bonus); classes — какие залы входят
TARIFFS = {
    "none": {"name": "Без тарифа", "pay": 0, "bonus": 0.0, "classes": ["standard", "advanced", "premium"]},
    "start": {"name": "Старт", "pay": 2500, "bonus": 0.05, "classes": ["standard"]},
    "active": {"name": "Актив", "pay": 4000, "bonus": 0.10, "classes": ["standard", "advanced"]},
    "premium": {"name": "Премиум", "pay": 7000, "bonus": 0.15, "classes": ["standard", "advanced", "premium"]},
}

REASON_TEXT = {"full": "мест нет", "gym": "зал закрыл этот час", "quota": "наши места на этот час кончились",
               "past": "этот час уже прошёл"}


def js_round(x: float) -> int:
    """Округление как Math.round в JavaScript: .5 — вверх (в Python round() округляет к чётному)."""
    return math.floor(x + 0.5)


def visit_price(load: float, price_min: int, price_max: int) -> int | None:
    """Цена визита при загрузке load (0…1). None — продажа закрыта."""
    if load >= CLOSE_AT:
        return None
    if load <= LOW_LOAD:
        price = price_min
    elif load >= HIGH_LOAD:
        price = price_max
    else:
        price = price_min + (price_max - price_min) * (load - LOW_LOAD) / (HIGH_LOAD - LOW_LOAD)
    return js_round(price / ROUND_TO) * ROUND_TO


def gym_share(price: int) -> int:
    """Сколько получает зал (клиент этого не видит)."""
    return js_round(price * (1 - COMMISSION))


def cancel_terms(price: int, minutes_left: int) -> dict | None:
    """Отмена: сколько вернётся и поздняя ли она. None — час уже начался."""
    if minutes_left <= 0:
        return None
    if minutes_left >= CANCEL_FREE_MINUTES:
        return {"refund": price, "late": False}
    return {"refund": js_round(price * LATE_CANCEL_REFUND), "late": True}


def no_show_refund(price: int) -> int:
    return js_round(price * NO_SHOW_REFUND)


def kept_price(price: int, status: str, refund: int = 0) -> int:
    """Часть цены, которая остаётся у сервиса и делится «как за визит» (зал — доля, мы — комиссия)."""
    if status == "arrived":
        return price
    if status == "no_show":
        return price - no_show_refund(price)
    if status == "late_cancel":
        return price - refund
    return 0  # «ожидает» и бесплатная отмена


def close_reason(load: float, hour: int, closed_hours, max_our_per_hour: int, booked: int) -> str | None:
    """Почему продажа на час закрыта: full / gym / quota. None — открыта."""
    if load >= CLOSE_AT:
        return "full"
    if hour in (closed_hours or []):
        return "gym"
    if booked >= max_our_per_hour:
        return "quota"
    return None


def current_load(capacity: int, hour: int, day_preds: list[float], people_now: dict | None, now) -> dict:
    """Загрузка на текущий час: отметка зала, если ей не больше 60 минут, иначе прогноз AI."""
    if people_now and people_now.get("updated_at"):
        minutes_ago = max(0, math.floor((now - people_now["updated_at"]).total_seconds() / 60))
        if minutes_ago <= FRESH_MINUTES:
            return {"L": min(1.0, people_now["n"] / capacity), "source": "gym", "minutes_ago": minutes_ago}
    i = HOURS.index(hour) if hour in HOURS else -1
    return {"L": day_preds[i] if i >= 0 else None, "source": "ai", "minutes_ago": None}
