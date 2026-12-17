"""Общие настройки тестов бэкенда.

Тесты работают с отдельной базой PostgreSQL (по умолчанию flexpass_test на этом компьютере):
    set TEST_DATABASE_URL=postgresql://flexpass:ПАРОЛЬ@127.0.0.1:5432/flexpass_test
    python -m pytest backend/tests -q
База пересоздаётся с нуля (DROP SCHEMA) — не указывайте рабочую базу.
"""
import itertools
import json
import os
import sys
from datetime import datetime
from pathlib import Path

import pytest

def _from_env_file(key: str) -> str | None:
    """TEST_DATABASE_URL из backend/.env (его пишет backend/setup.ps1)."""
    path = Path(__file__).resolve().parent.parent / ".env"
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith(key + "="):
                return line.split("=", 1)[1].strip()
    return None


TEST_DB = (os.environ.get("TEST_DATABASE_URL") or _from_env_file("TEST_DATABASE_URL")
           or "postgresql://flexpass@127.0.0.1:5432/flexpass_test")
os.environ["DATABASE_URL"] = TEST_DB
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import db, seed, settings, timeutil  # noqa: E402
from app.timeutil import BISHKEK  # noqa: E402

# «Сейчас» в тестах: вторник 15.12.2026, 14:20 по Бишкеку (прогноз модели есть на 15–21.12)
NOW = datetime(2026, 12, 15, 14, 20, tzinfo=BISHKEK)


@pytest.fixture(scope="session")
def seeded(tmp_path_factory):
    """Чистая база + демо-аккаунты во временной папке (настоящие пароли в backend/.secrets не трогаем)."""
    assert "flexpass_test" in TEST_DB, "Тесты пересоздают базу: укажите отдельную базу flexpass_test"
    secrets_dir = tmp_path_factory.mktemp("secrets")
    settings.SECRETS_DIR = secrets_dir
    settings.UPLOADS_DIR = tmp_path_factory.mktemp("uploads")
    timeutil.set_now(NOW)
    with db.transaction() as conn:
        report = seed.seed(conn, NOW, reset=True)
    assert report["gyms"] == 3 and report["forecast_rows"] > 0 and report["places"] >= 40
    return json.loads(seed.demo_file().read_text(encoding="utf-8"))


@pytest.fixture()
def api(seeded):
    """Клиент API на чистом состоянии: без новых аккаунтов, броней, отметок и сессий; настройки залов — по умолчанию."""
    from fastapi.testclient import TestClient
    from app.main import app

    timeutil.set_now(NOW)
    with db.transaction() as conn:
        conn.execute("DELETE FROM bookings WHERE NOT is_synthetic")
        conn.execute("DELETE FROM balance_tx")
        conn.execute("DELETE FROM payments")
        conn.execute("DELETE FROM gyms WHERE NOT is_demo")
        conn.execute("DELETE FROM users WHERE NOT is_demo")
        conn.execute("UPDATE users SET balance = %s, tariff = 'none', failed_logins = 0, locked_until = NULL "
                     "WHERE role = 'client'", (seed.DEMO_BALANCE,))
        for table in ("people_now", "sessions", "verify_codes", "verify_tickets", "auth_events"):
            conn.execute(f"DELETE FROM {table}")
        conn.execute("""UPDATE gyms SET price_min = default_price_min, price_max = default_price_max,
                               max_our_per_hour = default_max_our, closed_hours = '{}'""")
    with TestClient(app) as client:
        client.demo = seeded
        yield client
    timeutil.set_now(NOW)


@pytest.fixture()
def set_now():
    """Передвинуть «сейчас» внутри теста."""
    def _set(value: datetime):
        timeutil.set_now(value)
    yield _set
    timeutil.set_now(NOW)


_numbers = itertools.count(1)


def new_login(kind: str = "phone") -> str:
    n = next(_numbers)
    return f"+996 70{n:07d}" if kind == "phone" else f"user{n}@mail.kg"


def gym_form(**over) -> dict:
    form = {"category": "fitness", "name": "Тестовый зал", "address": "ул. Киевская, 1", "district": "Центр",
            "capacity": 30, "open_hour": 8, "close_hour": 22, "price_min": 200, "price_max": 400,
            "memberships": [{"name": "Месяц", "price": 2500, "kind": "days", "amount": 30}],
            "legal": {"org_name": "ИП Тестов", "inn": "12345678901234"}}
    form.update(over)
    return form


def signup(api, role: str = "client", login: str | None = None, **over) -> dict:
    """Регистрация как на сайте: код (тестовый режим отдаёт его в ответе) → проверка → данные."""
    login = login or new_login()
    r = api.post("/api/auth/code", json={"purpose": "signup", "login": login})
    assert r.status_code == 200, r.text
    code = r.json()["test_code"]
    r = api.post("/api/auth/verify", json={"purpose": "signup", "login": login, "code": code})
    assert r.status_code == 200, r.text
    body = {"ticket": r.json()["ticket"], "role": role, "password": "correct-horse", "first_name": "Айбек",
            "last_name": "Токтогулов", "consent": True}
    if role == "client":
        body.update(birth_year=2004, profile={"interests": ["yoga"], "district": "Джал"})
    else:
        body["gym"] = gym_form()
    body.update(over)
    r = api.post("/api/auth/register", json=body)
    assert r.status_code == 201, r.text
    data = r.json()
    data.update(login=login, password=body["password"], headers={"Authorization": f"Bearer {data['token']}"})
    return data


def new_client(api, balance: int = 1500) -> dict:
    """Клиент с балансом (как раньше — 1 500 сом, чтобы считать возвраты в тестах)."""
    c = signup(api)
    with db.transaction() as conn:
        conn.execute("UPDATE users SET balance = %s WHERE id = %s", (balance, c["user"]["id"]))
    return c


def owner_headers(api, gym_id: str) -> dict:
    """Вход демо-владельца зала-примера (пароль — из временного demo_accounts.json)."""
    a = api.demo[gym_id]
    r = api.post("/api/auth/login", json={"login": a["login"], "password": a["password"]})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}
