"""Время Бишкека (UTC+6 круглый год, без летнего времени)."""
import math
from datetime import date, datetime, timedelta, timezone

from . import settings

BISHKEK = timezone(timedelta(hours=6))
_override: datetime | None = None


def set_now(value: datetime | None) -> None:
    """Подменить «сейчас» (тесты). None — вернуть настоящее время."""
    global _override
    _override = value


def now() -> datetime:
    if _override is not None:
        return _override
    if settings.FIXED_NOW:
        fixed = datetime.fromisoformat(settings.FIXED_NOW)
        return fixed if fixed.tzinfo else fixed.replace(tzinfo=BISHKEK)
    return datetime.now(BISHKEK)


def at(day: date, hour: int) -> datetime:
    """Начало часа брони по времени Бишкека."""
    return datetime(day.year, day.month, day.day, hour, tzinfo=BISHKEK)


def minutes_until(day: date, hour: int, ref: datetime) -> int:
    """Сколько целых минут до начала часа (как на сайте: секунды не считаем)."""
    ref = ref.astimezone(BISHKEK).replace(second=0, microsecond=0)
    return math.floor((at(day, hour) - ref).total_seconds() / 60)


def monday_of(day: date) -> date:
    return day - timedelta(days=day.weekday())
