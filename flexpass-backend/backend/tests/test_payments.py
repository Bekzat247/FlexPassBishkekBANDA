"""Пополнение через платёж (шаг 31): баланс растёт только после «оплачен», повтор не пополняет второй раз,
отмена ничего не меняет, чужой платёж не виден и не подтверждается."""
from conftest import new_client, owner_headers


def balance(api, c):
    return api.get("/api/me", headers=c["headers"]).json()["balance"]


def pay(api, c, **body):
    return api.post("/api/payments", json={"method": "card", **body}, headers=c["headers"])


def confirm(api, c, pid, result="pay"):
    return api.post(f"/api/payments/{pid}/test-confirm", json={"result": result}, headers=c["headers"])


def test_amount_and_method_are_checked(api):
    c = new_client(api)
    for bad in (99, 50_001, 0, -100, 500.5, "500", None, True):
        r = pay(api, c, amount=bad)
        assert r.status_code == 400 and r.json()["error"] == "bad_amount", bad
    assert pay(api, c, amount=500, method="crypto").json()["error"] == "bad_method"
    assert pay(api, c, tariff="gold").json()["error"] == "bad_tariff"
    assert pay(api, c, tariff="none").json()["error"] == "bad_tariff"          # «Без тарифа» не покупают
    assert pay(api, c, amount=100).status_code == 201 and pay(api, c, amount=50_000).status_code == 201


def test_balance_grows_only_after_paid_and_once(api):
    c = new_client(api, balance=0)
    p = pay(api, c, amount=1000).json()
    assert p["status"] == "created" and p["pay_url"] == f"#/pay/{p['id']}" and p["number"].startswith("FP-")
    assert balance(api, c) == 0                                                  # создан — денег ещё нет
    r = confirm(api, c, p["id"])
    assert r.status_code == 200 and r.json()["status"] == "paid" and balance(api, c) == 1000
    again = confirm(api, c, p["id"])                                             # повторный «вебхук»
    assert again.status_code == 200 and again.json()["status"] == "paid" and balance(api, c) == 1000
    assert confirm(api, c, p["id"], "cancel").status_code == 409                 # оплаченный не отменить


def test_cancel_changes_nothing(api):
    c = new_client(api, balance=0)
    p = pay(api, c, amount=2000, method="wallet").json()
    r = confirm(api, c, p["id"], "cancel")
    assert r.json()["status"] == "cancelled" and balance(api, c) == 0
    assert confirm(api, c, p["id"]).status_code == 409 and balance(api, c) == 0  # после отмены не оплатить
    assert confirm(api, c, p["id"], "steal").status_code == 400                # неизвестный итог


def test_package_gives_bonus_and_tariff(api):
    c = new_client(api, balance=0)
    p = pay(api, c, tariff="premium").json()
    assert p["amount"] == 7000 and p["bonus"] == 1050 and p["credit"] == 8050
    confirm(api, c, p["id"])
    me = api.get("/api/me", headers=c["headers"]).json()
    assert me["balance"] == 8050 and me["tariff"] == "premium"
    assert api.post("/api/me/tariff", json={"tariff": "start"}, headers=c["headers"]).status_code == 402  # пакет — только оплатой
    assert api.post("/api/me/tariff", json={"tariff": "none"}, headers=c["headers"]).status_code == 200


def test_someone_elses_payment(api):
    a, b = new_client(api, balance=0), new_client(api, balance=0)
    p = pay(api, a, amount=500).json()
    assert api.get(f"/api/payments/{p['id']}", headers=b["headers"]).status_code == 404
    assert confirm(api, b, p["id"]).status_code == 404 and balance(api, a) == 0 and balance(api, b) == 0
    assert api.get("/api/payments/not-a-uuid", headers=a["headers"]).status_code == 404
    gym = owner_headers(api, "g1")
    assert api.post("/api/payments", json={"amount": 500, "method": "card"}, headers=gym).status_code == 403


def test_receipts(api):
    c = new_client(api, balance=0)
    first = pay(api, c, amount=500).json()
    confirm(api, c, first["id"])
    second = pay(api, c, tariff="start", method="wallet").json()
    confirm(api, c, second["id"], "cancel")
    rows = api.get("/api/me/payments", headers=c["headers"]).json()["payments"]
    assert [(r["number"], r["status"]) for r in rows] == [(second["number"], "cancelled"), (first["number"], "paid")]
    assert all(set(r) >= {"amount", "bonus", "method", "created_at", "number"} for r in rows)
    text = str(rows).lower()
    assert not any(word in text for word in ("card_number", "cvv", "pan", "expiry"))   # данных карты нет
