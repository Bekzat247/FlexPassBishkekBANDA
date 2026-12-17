"""Аккаунты: код подтверждения, регистрация клиента и зала, вход, блокировка, сессии, права, удаление.

Правила — council/2026-12-16_0345_auth/decision.md и TASKS.md, шаг 28.
"""
from datetime import timedelta

from app import db, settings

from conftest import NOW, gym_form, new_client, new_login, owner_headers, signup

TODAY = NOW.date().isoformat()


def code_for(api, login, purpose="signup"):
    r = api.post("/api/auth/code", json={"purpose": purpose, "login": login})
    assert r.status_code == 200, r.text
    return r.json()


# ---------- Поля ----------

def test_phone_and_email_are_normalized(api):
    r = code_for(api, "0555 12-34-56")
    assert r["channel"] == "phone" and r["target"] == "+996555123456" and r["test_mode"] is True
    r = code_for(api, "  Aibek@Gmail.COM ")
    assert r["channel"] == "email" and r["target"] == "aibek@gmail.com"
    for bad in ("12345", "+7 999 123 45 67", "abc@", "555 12 34 5x"):
        res = api.post("/api/auth/code", json={"purpose": "signup", "login": bad})
        assert res.status_code == 400 and res.json()["error"] in ("bad_phone", "bad_email")


def test_register_checks_fields(api):
    login = new_login()
    code = code_for(api, login)["test_code"]
    ticket = api.post("/api/auth/verify", json={"purpose": "signup", "login": login, "code": code}).json()["ticket"]
    base = {"ticket": ticket, "role": "client", "password": "correct-horse", "first_name": "Айбек",
            "last_name": "Токтогулов", "birth_year": 2004, "consent": True}
    for bad, error in (({"password": "short"}, "weak_password"), ({"first_name": "123"}, "bad_name"),
                       ({"birth_year": NOW.year - 15}, "too_young"), ({"birth_year": 1800}, "bad_year"),
                       ({"consent": False}, "no_consent"), ({"role": "admin"}, "bad_role")):
        r = api.post("/api/auth/register", json={**base, **bad})
        assert r.status_code == 400 and r.json()["error"] == error, (bad, r.text)
    # ошибка в полях не тратит билет: после исправления регистрация проходит
    r = api.post("/api/auth/register", json=base)
    assert r.status_code == 201, r.text
    assert r.json()["user"]["birth_year"] == 2004 and "password" not in r.text and "correct-horse" not in r.text


def test_profile_keeps_only_known_values(api):
    c = signup(api, profile={"goal": "fit", "interests": ["yoga", "boxing"], "weight": 80, "district": "Марс"})
    assert c["user"]["profile"] == {"goal": "fit", "interests": ["yoga"], "times": [], "district": None}


# ---------- Код подтверждения ----------

def test_wrong_code_and_attempts(api):
    login = new_login()
    code = code_for(api, login)["test_code"]
    wrong = "000000" if code != "000000" else "111111"
    for left in (4, 3, 2, 1):
        r = api.post("/api/auth/verify", json={"purpose": "signup", "login": login, "code": wrong})
        assert r.status_code == 400 and r.json()["attempts_left"] == left
    r = api.post("/api/auth/verify", json={"purpose": "signup", "login": login, "code": wrong})
    assert r.status_code == 429 and r.json()["error"] == "code_attempts"
    r = api.post("/api/auth/verify", json={"purpose": "signup", "login": login, "code": code})
    assert r.status_code == 429                               # даже верный код после 5 ошибок — нет


def test_code_expires(api, set_now):
    login = new_login()
    code = code_for(api, login)["test_code"]
    set_now(NOW + timedelta(minutes=settings.CODE_MINUTES, seconds=1))
    r = api.post("/api/auth/verify", json={"purpose": "signup", "login": login, "code": code})
    assert r.status_code == 400 and r.json()["error"] == "code_expired"


def test_code_send_limits(api, set_now):
    login = new_login()
    code_for(api, login)
    r = api.post("/api/auth/code", json={"purpose": "signup", "login": login})
    assert r.status_code == 429 and r.json()["error"] == "code_wait" and 0 < r.json()["wait"] <= 60
    for i in range(1, 5):                                     # ещё 4 кода с паузой в минуту — всего 5 за час
        set_now(NOW + timedelta(minutes=i, seconds=1))
        code_for(api, login)
    set_now(NOW + timedelta(minutes=6))
    r = api.post("/api/auth/code", json={"purpose": "signup", "login": login})
    assert r.status_code == 429 and r.json()["error"] == "code_limit"
    set_now(NOW + timedelta(minutes=61))                      # через час снова можно
    code_for(api, login)


def test_code_is_single_use_and_ticket_too(api):
    login = new_login()
    code = code_for(api, login)["test_code"]
    ok = api.post("/api/auth/verify", json={"purpose": "signup", "login": login, "code": code})
    again = api.post("/api/auth/verify", json={"purpose": "signup", "login": login, "code": code})
    assert ok.status_code == 200 and again.json()["error"] == "code_expired"
    body = {"ticket": ok.json()["ticket"], "role": "client", "password": "correct-horse", "first_name": "Айбек",
            "last_name": "Т", "birth_year": 2000, "consent": True}
    assert api.post("/api/auth/register", json=body).status_code == 201
    assert api.post("/api/auth/register", json=body).json()["error"] == "bad_ticket"


def test_codes_are_stored_as_hashes(api):
    login = new_login()
    code = code_for(api, login)["test_code"]
    with db.transaction() as conn:
        row = conn.execute("SELECT * FROM verify_codes WHERE target = %s", (f"+996{login[-9:]}",)).fetchone()
    assert row and code not in str(dict(row))


def test_duplicate_phone_or_email(api, set_now):
    c = signup(api)
    e = signup(api, login="Same@Mail.kg")
    set_now(NOW + timedelta(seconds=61))                      # новый код на тот же номер — через минуту
    code = code_for(api, c["login"])["test_code"]
    r = api.post("/api/auth/verify", json={"purpose": "signup", "login": c["login"], "code": code})
    assert r.status_code == 409 and r.json()["error"] == "account_exists"
    code = code_for(api, "same@mail.KG")["test_code"]
    r = api.post("/api/auth/verify", json={"purpose": "signup", "login": "same@mail.kg", "code": code})
    assert r.status_code == 409 and e["user"]["email"] == "same@mail.kg"


# ---------- Вход, блокировка, сессия ----------

def test_login_right_and_wrong(api):
    c = signup(api)
    r = api.post("/api/auth/login", json={"login": c["login"], "password": c["password"]})
    assert r.status_code == 200 and r.json()["user"]["role"] == "client"
    wrong = api.post("/api/auth/login", json={"login": c["login"], "password": "wrong-password"})
    nobody = api.post("/api/auth/login", json={"login": new_login(), "password": "wrong-password"})
    assert wrong.status_code == nobody.status_code == 401
    assert wrong.json() == nobody.json()                     # один ответ: не выдаём, есть ли аккаунт


def test_lock_after_five_wrong_passwords(api, set_now):
    c = signup(api)
    for _ in range(4):
        assert api.post("/api/auth/login", json={"login": c["login"], "password": "nope-nope"}).status_code == 401
    r = api.post("/api/auth/login", json={"login": c["login"], "password": "nope-nope"})
    assert r.status_code == 429 and r.json()["error"] == "locked"
    r = api.post("/api/auth/login", json={"login": c["login"], "password": c["password"]})
    assert r.status_code == 429                               # верный пароль во время блокировки — тоже нет
    set_now(NOW + timedelta(minutes=settings.LOCK_MINUTES, seconds=1))
    assert api.post("/api/auth/login", json={"login": c["login"], "password": c["password"]}).status_code == 200


def test_session_expires_and_logout(api, set_now):
    c = signup(api)
    assert api.get("/api/me", headers=c["headers"]).status_code == 200
    second = api.post("/api/auth/login", json={"login": c["login"], "password": c["password"]}).json()
    h2 = {"Authorization": f"Bearer {second['token']}"}
    assert api.post("/api/auth/logout", headers=c["headers"]).status_code == 200
    assert api.get("/api/me", headers=c["headers"]).status_code == 401   # «Выйти» закрыла эту сессию…
    assert api.get("/api/me", headers=h2).status_code == 200             # …а другая осталась
    set_now(NOW + timedelta(days=settings.SESSION_DAYS, minutes=1))
    assert api.get("/api/me", headers=h2).status_code == 401
    with db.transaction() as conn:                            # в базе — только хэш токена
        assert not conn.execute("SELECT 1 FROM sessions WHERE token_hash = %s", (second["token"],)).fetchone()


def test_forgot_password(api, set_now):
    c = signup(api)
    set_now(NOW + timedelta(seconds=61))
    code = code_for(api, c["login"], "reset")["test_code"]
    ticket = api.post("/api/auth/verify", json={"purpose": "reset", "login": c["login"], "code": code}).json()["ticket"]
    r = api.post("/api/auth/reset", json={"ticket": ticket, "password": "new-password-1"})
    assert r.status_code == 200
    assert api.get("/api/me", headers=c["headers"]).status_code == 401   # старые входы закрыты
    assert api.post("/api/auth/login", json={"login": c["login"], "password": "new-password-1"}).status_code == 200
    # на чужой номер код уходит, но «аккаунта нет» — только после верного кода
    other = new_login()
    code = code_for(api, other, "reset")["test_code"]
    r = api.post("/api/auth/verify", json={"purpose": "reset", "login": other, "code": code})
    assert r.status_code == 404 and r.json()["error"] == "no_account"


def test_change_password(api):
    c = signup(api)
    bad = api.post("/api/me/password", json={"old_password": "wrong", "new_password": "another-pass"},
                   headers=c["headers"])
    assert bad.status_code == 400
    ok = api.post("/api/me/password", json={"old_password": c["password"], "new_password": "another-pass"},
                  headers=c["headers"])
    assert ok.status_code == 200 and api.get("/api/me", headers=c["headers"]).status_code == 200


# ---------- Права ----------

def test_no_action_without_login(api):
    body = {"gym_id": "g1", "date": TODAY, "hour": 16}
    for method, url, json in (("post", "/api/bookings", body), ("post", "/api/bookings/FP-AAAA/cancel", None),
                              ("post", "/api/payments", {"amount": 100, "method": "card"}), ("get", "/api/me/payments", None),
                              ("post", "/api/me/tariff", {"tariff": "none"}),
                              ("post", "/api/admin/gyms/g1/checkin", {"code": "FP-AAAA"}),
                              ("post", "/api/admin/gyms/g1/people", {"n": 3}),
                              ("put", "/api/admin/gyms/g1/settings",
                               {"price_min": 1, "price_max": 2, "max_our_per_hour": 1, "closed_hours": []}),
                              ("post", "/api/admin/gyms/g1/settings/reset", None),
                              ("get", "/api/gym/me", None), ("get", "/api/me", None)):
        r = getattr(api, method)(url, json=json) if json is not None else getattr(api, method)(url)
        assert r.status_code == 401 and r.json()["error"] == "login_required", url


def test_example_cabinet_is_read_only_without_login(api):
    before = api.get("/api/state").json()["settings"]["g1"]
    d = api.get("/api/admin/gyms/g1/dashboard")
    assert d.status_code == 200 and d.json()["gym"]["id"] == "g1"
    assert api.get("/api/admin/gyms/g1/payouts/history").status_code == 200
    assert api.post("/api/admin/gyms/g1/people", json={"n": 5}).status_code == 401
    assert api.get("/api/state").json()["settings"]["g1"] == before


def test_preview_hides_client_codes_and_names(api):
    c = new_client(api)
    code = api.post("/api/bookings", json={"gym_id": "g1", "date": TODAY, "hour": 16}, headers=c["headers"]).json()["code"]
    seen = api.get("/api/admin/gyms/g1/bookings").json()["bookings"]
    assert code not in str(seen) and "Айбек" not in str(seen)
    own = api.get("/api/admin/gyms/g1/bookings", headers=owner_headers(api, "g1")).json()["bookings"]
    mine = next(b for b in own if b["code"] == code)
    assert mine["client"] == "Айбек Т." and c["login"] not in str(own)


def test_client_cannot_use_gym_api_and_gym_cannot_book(api):
    c = new_client(api)
    assert api.post("/api/admin/gyms/g1/people", json={"n": 3}, headers=c["headers"]).status_code == 403
    assert api.get("/api/gym/me", headers=c["headers"]).status_code == 403
    adm = owner_headers(api, "g1")
    r = api.post("/api/bookings", json={"gym_id": "g1", "date": TODAY, "hour": 16}, headers=adm)
    assert r.status_code == 403 and r.json()["error"] == "wrong_role"


def test_gym_a_cannot_touch_gym_b(api):
    a = signup(api, "gym")
    b = signup(api, "gym", gym=gym_form(name="Другой зал"))
    gym_b = api.get("/api/gym/me", headers=b["headers"]).json()["gym"]["id"]
    assert api.get(f"/api/admin/gyms/{gym_b}/bookings", headers=a["headers"]).status_code == 404
    assert api.post(f"/api/admin/gyms/{gym_b}/people", json={"n": 1}, headers=a["headers"]).status_code == 404
    assert api.post("/api/admin/gyms/g1/people", json={"n": 1}, headers=a["headers"]).status_code == 404


# ---------- Зал: регистрация и проверка командой ----------

def test_gym_signup_is_pending_until_approved(api):
    g = signup(api, "gym", gym=gym_form(open_hour=9, close_hour=21))
    mine = api.get("/api/gym/me", headers=g["headers"]).json()
    gym_id = mine["gym"]["id"]
    assert mine["gym"]["status"] == "pending" and mine["legal"]["inn"] == "12345678901234"
    assert mine["gym"]["open_hour"] == 9 and mine["gym"]["close_hour"] == 20     # последний час — 20:00–21:00
    assert gym_id not in [x["id"] for x in api.get("/api/site").json()["gyms"]]   # клиенты не видят
    assert gym_id in [x["id"] for x in api.get("/api/site", headers=g["headers"]).json()["gyms"]]  # владелец — да
    c = new_client(api)
    r = api.post("/api/bookings", json={"gym_id": gym_id, "date": TODAY, "hour": 16}, headers=c["headers"])
    assert r.status_code == 404
    # владелец уже может работать с настройками
    s = {"price_min": 200, "price_max": 450, "max_our_per_hour": 5, "closed_hours": []}
    assert api.put(f"/api/admin/gyms/{gym_id}/settings", json=s, headers=g["headers"]).status_code == 200
    with db.transaction() as conn:
        from app import gym_owner
        gym_owner.set_status(conn, gym_id, "approved")
    site = api.get("/api/site").json()
    assert gym_id in [x["id"] for x in site["gyms"]] and site["forecast"]["gyms"][gym_id][TODAY]["load_pred"]
    r = api.post("/api/bookings", json={"gym_id": gym_id, "date": TODAY, "hour": 16}, headers=c["headers"])
    assert r.status_code == 201, r.text
    r = api.post("/api/bookings", json={"gym_id": gym_id, "date": TODAY, "hour": 22}, headers=c["headers"])
    assert r.json().get("reason") == "gym"                   # после 21:00 зал закрыт


def test_gym_form_checks(api):
    for bad in ({"category": "boxing"}, {"capacity": 0}, {"open_hour": 20, "close_hour": 10},
                {"price_min": 500, "price_max": 100}, {"legal": {"org_name": "ИП", "inn": "12"}},
                {"district": "Луна"}, {"place_id": "osm-n0"},
                {"memberships": [{"name": "Месяц", "price": 100, "kind": "years", "amount": 1}]}):
        login = new_login()
        code = code_for(api, login)["test_code"]
        ticket = api.post("/api/auth/verify", json={"purpose": "signup", "login": login, "code": code}).json()["ticket"]
        r = api.post("/api/auth/register", json={"ticket": ticket, "role": "gym", "password": "correct-horse",
                                                 "first_name": "Айбек", "last_name": "Т", "consent": True,
                                                 "gym": gym_form(**bad)})
        assert r.status_code == 400, (bad, r.text)


def test_gym_from_catalog_and_place_taken(api):
    import json
    places = json.loads((settings.DATA_DIR / "catalog.json").read_text(encoding="utf-8"))["places"]
    place = places[0]
    g = signup(api, "gym", gym=gym_form(place_id=place["id"], name="Неважно"))
    gym = api.get("/api/gym/me", headers=g["headers"]).json()["gym"]
    assert gym["name"] == place["name"] and gym["place_id"] == place["id"] and gym["lat"] == place["lat"]
    login = new_login()
    code = code_for(api, login)["test_code"]
    ticket = api.post("/api/auth/verify", json={"purpose": "signup", "login": login, "code": code}).json()["ticket"]
    r = api.post("/api/auth/register", json={"ticket": ticket, "role": "gym", "password": "correct-horse",
                                             "first_name": "Айбек", "last_name": "Т", "consent": True,
                                             "gym": gym_form(place_id=place["id"])})
    assert r.status_code == 409 and r.json()["error"] == "place_taken"
    # пока зал на проверке, место в каталоге не подключено; после одобрения — ведёт на зал
    by_id = lambda: {p["id"]: p for p in api.get("/api/places").json()["places"]}   # noqa: E731
    assert by_id()[place["id"]]["gym_id"] is None
    with db.transaction() as conn:
        from app import gym_owner
        gym_owner.set_status(conn, gym["id"], "approved")
    assert by_id()[place["id"]]["gym_id"] == gym["id"]


def test_document_upload(api):
    g = signup(api, "gym")
    h = g["headers"]
    assert api.post("/api/gym/me/document", content=b"hello", headers=h).json()["error"] == "bad_file"
    big = b"%PDF" + b"0" * settings.UPLOAD_MAX_BYTES
    assert api.post("/api/gym/me/document", content=big, headers=h).status_code == 413
    assert api.post("/api/gym/me/document", content=b"%PDF-1.4 test", headers=h).status_code == 200
    legal = api.get("/api/gym/me", headers=h).json()["legal"]
    assert legal["has_document"] is True and "doc_file" not in legal
    files = list(settings.UPLOADS_DIR.rglob("*.pdf"))
    assert len(files) == 1 and files[0].read_bytes() == b"%PDF-1.4 test"


# ---------- Удаление аккаунта ----------

def test_delete_account_erases_personal_data(api):
    c = new_client(api)
    code = api.post("/api/bookings", json={"gym_id": "g1", "date": TODAY, "hour": 16}, headers=c["headers"]).json()["code"]
    assert api.post("/api/me/delete", json={"password": "wrong"}, headers=c["headers"]).status_code == 400
    assert api.post("/api/me/delete", json={"password": c["password"]}, headers=c["headers"]).status_code == 200
    assert api.get("/api/me", headers=c["headers"]).status_code == 401
    with db.transaction() as conn:
        u = conn.execute("SELECT * FROM users WHERE id = %s", (c["user"]["id"],)).fetchone()
        b = conn.execute("SELECT * FROM bookings WHERE code = %s", (code,)).fetchone()
    assert u["phone"] is u["email"] is u["first_name"] is u["last_name"] is u["birth_year"] is None
    assert u["profile"] == {} and u["deleted_at"] is not None
    assert b and b["client_id"] == u["id"] and b["price"] > 0          # бронь осталась для расчётов с залом
    own = api.get("/api/admin/gyms/g1/bookings", headers=owner_headers(api, "g1")).json()["bookings"]
    assert next(x for x in own if x["code"] == code)["client"] == "аккаунт удалён"
    # тот же номер можно зарегистрировать снова (новый код — через минуту)
    with db.transaction() as conn:
        conn.execute("DELETE FROM verify_codes")
    assert signup(api, login=c["login"])["user"]["role"] == "client"


def test_deleted_gym_owner_hides_gym(api):
    g = signup(api, "gym")
    gym_id = api.get("/api/gym/me", headers=g["headers"]).json()["gym"]["id"]
    with db.transaction() as conn:
        conn.execute("UPDATE gyms SET status = 'approved' WHERE id = %s", (gym_id,))
    assert api.post("/api/me/delete", json={"password": g["password"]}, headers=g["headers"]).status_code == 200
    assert gym_id not in [x["id"] for x in api.get("/api/site").json()["gyms"]]


def test_secrets_never_in_responses(api):
    c = signup(api)
    for r in (api.post("/api/auth/login", json={"login": c["login"], "password": c["password"]}),
              api.get("/api/me", headers=c["headers"])):
        assert c["password"] not in r.text and "password_hash" not in r.text and "scrypt" not in r.text


# ---------- Язык письма с кодом (шаг 32) ----------

def test_code_email_in_user_language():
    from app import notify
    texts = {lang: notify.code_message("123456", "signup", lang) for lang in ("ru", "ky", "en", "xx")}
    assert all("123456" in body for _, body in texts.values())
    assert "Ваш код FlexPass" in texts["ru"][1] and "кодуңуз" in texts["ky"][1] and "Your FlexPass code" in texts["en"][1]
    assert texts["xx"] == texts["ru"]                       # неизвестный язык — по-русски
