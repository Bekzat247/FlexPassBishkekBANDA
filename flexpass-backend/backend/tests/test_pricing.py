"""Формула цены и правила денег на сервере дают те же числа, что сайт (src/lib/pricing.test.js)."""
from datetime import datetime

import pytest

from app import pricing as P
from app.timeutil import BISHKEK


@pytest.mark.parametrize("load, want", [(0.20, 150), (0.45, 220), (0.70, 330), (0.90, 400), (0.97, None)])
def test_visit_price(load, want):
    assert P.visit_price(load, 150, 400) == want


def test_js_rounding_half_up():
    assert P.js_round(187.5) == 188 and P.js_round(2.5) == 3   # как Math.round, а не «к чётному»


def test_gym_share():
    assert P.gym_share(330) == 264


def test_close_reasons():
    assert P.close_reason(0.5, 19, [19], 3, 0) == "gym"
    assert P.close_reason(0.5, 14, [19], 3, 3) == "quota"
    assert P.close_reason(0.5, 14, [19], 3, 2) is None
    assert P.close_reason(0.96, 14, [19], 3, 0) == "full"


def test_current_load_from_gym_and_ai():
    now = datetime(2026, 12, 15, 14, 30, tzinfo=BISHKEK)
    forecast = [0.25] * 16
    fresh = {"n": 30, "updated_at": datetime(2026, 12, 15, 14, 15, tzinfo=BISHKEK)}
    old = {"n": 30, "updated_at": datetime(2026, 12, 15, 13, 0, tzinfo=BISHKEK)}
    ahead = {"n": 30, "updated_at": datetime(2026, 12, 15, 14, 32, tzinfo=BISHKEK)}
    assert P.current_load(40, 14, forecast, fresh, now)["L"] == 0.75
    assert P.current_load(40, 14, forecast, old, now)["source"] == "ai"
    assert P.current_load(40, 14, forecast, ahead, now)["minutes_ago"] == 0


@pytest.mark.parametrize("price, minutes, want", [
    (380, 180, {"refund": 380, "late": False}),
    (380, 60, {"refund": 380, "late": False}),
    (380, 59, {"refund": 190, "late": True}),
    (380, 1, {"refund": 190, "late": True}),
    (375, 30, {"refund": 188, "late": True}),
])
def test_cancel_terms(price, minutes, want):
    assert P.cancel_terms(price, minutes) == want


def test_cancel_after_start_is_impossible():
    assert P.cancel_terms(380, 0) is None


def test_kept_price():
    assert 188 + P.kept_price(375, "late_cancel", 188) == 375
    assert P.kept_price(380, "late_cancel", 190) == 190
    assert P.gym_share(P.kept_price(380, "late_cancel", 190)) == 152
    assert P.kept_price(380, "arrived") == 380
    assert P.kept_price(380, "cancelled", 380) == 0
    assert P.kept_price(380, "pending") == 0


def test_no_show_refund_is_half():
    assert P.no_show_refund(380) == 190
    assert P.kept_price(380, "no_show") == 190
    assert P.no_show_refund(375) + P.kept_price(375, "no_show") == 375
