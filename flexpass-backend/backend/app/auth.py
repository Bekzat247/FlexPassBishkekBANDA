"""Аккаунты: код подтверждения → регистрация, вход по паролю, сессии, «Забыли пароль?», профиль, удаление.

Правила безопасности (council/2026-12-16_0345_auth/decision.md):
- пароль — hashlib.scrypt с солью, сравнение hmac.compare_digest; коды и токены в базе — только хэши;
- код: 6 цифр, 10 минут, 5 попыток, не чаще раза в 60 с и не больше 5 в час на номер/email, 20 в час с адреса;
- есть ли аккаунт, говорим только после верного кода; на неверный вход — один ответ для всех случаев;
- 5 неверных паролей подряд — аккаунт закрыт на 15 минут; 30 неверных входов в час с адреса — пауза;
- пароли и коды не пишем в журнал, файлы и ответы API (код — только у тестового провайдера SMS/email).
"""
import hashlib
import hmac
import math
import re
import secrets
import uuid
from datetime import datetime, timedelta

from psycopg.types.json import Jsonb

from . import notify, settings
from .services import ApiError

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
NAME_RE = re.compile(r"^[A-Za-zА-Яа-яЁёҢңӨөҮү][A-Za-zА-Яа-яЁёҢңӨөҮү'’ -]{0,39}$")

# Фитнес-профиль клиента (необязательный): только эти значения. Здоровье, вес, рост не собираем.
GOALS = ("fit", "strength", "endurance", "flexibility", "stress")
INTERESTS = ("fitness", "yoga", "pilates")
TIMES = ("morning", "day", "evening")
DISTRICTS = ("Центр", "Золотой квадрат", "Джал", "Асанбай", "Восток-5", "Аламедин-1", "7 мкр", "11 мкр", "Другой")

# ---------- Пароль ----------

SCRYPT_N, SCRYPT_R, SCRYPT_P = 2 ** 14, 8, 1


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=32)
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt.hex()}${h.hex()}"


def check_password(password: str, stored: str) -> bool:
    try:
        kind, n, r, p, salt, expected = stored.split("$")
        if kind != "scrypt":
            return False
        got = hashlib.scrypt(password.encode("utf-8"), salt=bytes.fromhex(salt), n=int(n), r=int(r), p=int(p),
                             dklen=len(expected) // 2)
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(got.hex(), expected)


_dummy_hash = None


def _dummy() -> str:
    """Хэш-заглушка: при входе в несуществующий аккаунт тратим то же время, что на проверку пароля."""
    global _dummy_hash
    if _dummy_hash is None:
        _dummy_hash = hash_password(secrets.token_hex(8))
    return _dummy_hash


def password_rules(password) -> str:
    if not isinstance(password, str) or len(password) < settings.PASSWORD_MIN:
        raise ApiError(400, "weak_password", f"Пароль — не короче {settings.PASSWORD_MIN} символов.")
    if len(password) > 128:
        raise ApiError(400, "weak_password", "Пароль — не длиннее 128 символов.")
    return password


# ---------- Телефон, email, имя ----------

def normalize_login(raw) -> tuple[str, str]:
    """Телефон или email → ('phone', '+996XXXXXXXXX') или ('email', 'name@mail.kg')."""
    raw = (raw or "").strip() if isinstance(raw, str) else ""
    if "@" in raw:
        email = raw.lower()
        if len(email) > 254 or not EMAIL_RE.match(email):
            raise ApiError(400, "bad_email", "Проверьте email: например, name@gmail.com.")
        return "email", email
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 12 and digits.startswith("996"):
        digits = digits[3:]
    elif len(digits) == 10 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) != 9 or re.sub(r"[\d\s()+-]", "", raw):
        raise ApiError(400, "bad_phone", "Номер — +996 и 9 цифр, например +996 555 123 456.")
    return "phone", "+996" + digits


def clean_name(value, what: str) -> str:
    value = " ".join((value or "").split()) if isinstance(value, str) else ""
    if not NAME_RE.match(value):
        raise ApiError(400, "bad_name", f"{what}: только буквы, до 40 символов.")
    return value


def clean_birth_year(value, now: datetime) -> int:
    try:
        year = int(value)
    except (TypeError, ValueError):
        raise ApiError(400, "bad_year", "Укажите год рождения, например 2005.")
    if year < 1920 or year > now.year:
        raise ApiError(400, "bad_year", "Укажите год рождения, например 2005.")
    if now.year - year < settings.MIN_AGE:
        raise ApiError(400, "too_young", f"FlexPass — с {settings.MIN_AGE} лет.", min_age=settings.MIN_AGE)
    return year


def clean_profile(p) -> dict:
    """Фитнес-профиль: незнакомые поля и значения просто отбрасываем."""
    p = p if isinstance(p, dict) else {}
    as_list = lambda v, allowed: [x for x in (v if isinstance(v, list) else []) if x in allowed][:5]  # noqa: E731
    return {
        "goal": p.get("goal") if p.get("goal") in GOALS else None,
        "interests": as_list(p.get("interests"), INTERESTS),
        "times": as_list(p.get("times"), TIMES),
        "district": p.get("district") if p.get("district") in DISTRICTS else None,
    }


def short_name(first: str | None, last: str | None) -> str:
    """Как зал видит клиента: «Айбек Т.» — без телефона и email."""
    if not first:
        return "аккаунт удалён"
    return f"{first} {last[0]}." if last else first


def user_out(u: dict) -> dict:
    return {"id": str(u["id"]), "role": u["role"], "first_name": u["first_name"], "last_name": u["last_name"],
            "name": short_name(u["first_name"], u["last_name"]), "phone": u["phone"], "email": u["email"],
            "birth_year": u["birth_year"], "profile": u["profile"] or {}, "is_demo": u["is_demo"]}


def find_user(conn, channel: str, target: str, lock: bool = False) -> dict | None:
    column = "phone" if channel == "phone" else "lower(email)"
    return conn.execute(f"SELECT * FROM users WHERE {column} = %s AND deleted_at IS NULL"
                        + (" FOR UPDATE" if lock else ""), (target,)).fetchone()


# ---------- Адрес клиента (для лимитов) ----------

def client_ip(request) -> str:
    """uvicorn слушает только 127.0.0.1: внешние запросы приходят через наш туннель, ему доверяем.
    Cloudflare ставит cf-connecting-ip сам; ngrok дописывает адрес в конец X-Forwarded-For."""
    peer = request.client.host if request.client else ""
    if peer in ("127.0.0.1", "::1", "testclient"):
        cf = request.headers.get("cf-connecting-ip")
        if cf:
            return cf.strip()[:64]
        xff = request.headers.get("x-forwarded-for")
        if xff:
            return xff.split(",")[-1].strip()[:64]
    return peer or "unknown"


def _ip_count(conn, ip: str, kind: str, now: datetime) -> int:
    return conn.execute("SELECT count(*) AS n FROM auth_events WHERE ip = %s AND kind = %s AND at > %s",
                        (ip, kind, now - timedelta(hours=1))).fetchone()["n"]


# ---------- Код подтверждения и билет ----------

def _code_hash(salt: str, code: str) -> str:
    return hashlib.sha256(f"{salt}:{code}".encode("utf-8")).hexdigest()


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def request_code(conn, purpose: str, raw_target, ip: str, now: datetime, lang: str = "ru") -> dict:
    if purpose not in ("signup", "reset"):
        raise ApiError(400, "bad_purpose", "Неизвестное действие.")
    channel, target = normalize_login(raw_target)
    last = conn.execute("SELECT created_at FROM verify_codes WHERE target = %s ORDER BY created_at DESC LIMIT 1",
                        (target,)).fetchone()
    if last:
        wait = settings.CODE_RESEND_SECONDS - (now - last["created_at"]).total_seconds()
        if wait > 0:
            raise ApiError(429, "code_wait", f"Новый код можно получить через {math.ceil(wait)} с.", wait=math.ceil(wait))
    sent = conn.execute("SELECT count(*) AS n FROM verify_codes WHERE target = %s AND created_at > %s",
                        (target, now - timedelta(hours=1))).fetchone()["n"]
    if sent >= settings.CODE_PER_HOUR:
        raise ApiError(429, "code_limit", f"На этот {'номер' if channel == 'phone' else 'email'} уже отправили "
                       f"{settings.CODE_PER_HOUR} кодов за час. Попробуйте позже.", per_hour=settings.CODE_PER_HOUR)
    if _ip_count(conn, ip, "code", now) >= settings.CODE_PER_HOUR_IP:
        raise ApiError(429, "ip_limit", "Слишком много кодов с вашего адреса. Попробуйте через час.")
    code = f"{secrets.randbelow(10 ** 6):06d}"
    salt = secrets.token_hex(8)
    conn.execute(
        """INSERT INTO verify_codes (purpose, channel, target, salt, code_hash, expires_at, ip, created_at)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
        (purpose, channel, target, salt, _code_hash(salt, code), now + timedelta(minutes=settings.CODE_MINUTES), ip, now))
    conn.execute("INSERT INTO auth_events (kind, ip, at) VALUES ('code', %s, %s)", (ip, now))
    subject, text = notify.code_message(code, purpose, lang)
    if channel == "phone":
        provider = notify.sms_provider()
        send = lambda: provider.send(target, text)  # noqa: E731
    else:
        provider = notify.email_provider()
        send = lambda: provider.send(target, subject, text)  # noqa: E731
    try:
        send()
    except notify.SendError:
        raise ApiError(502, "send_failed", "Не удалось отправить письмо с кодом. Попробуйте ещё раз через минуту.")
    out = {"ok": True, "channel": channel, "target": target, "expires_in": settings.CODE_MINUTES * 60,
           "resend_in": settings.CODE_RESEND_SECONDS, "test_mode": provider.is_test}
    if provider.is_test:
        out["test_code"] = code  # только тестовый провайдер: настоящего SMS-шлюза или SMTP нет
    return out


def verify_code(conn, purpose: str, raw_target, code, now: datetime) -> dict:
    channel, target = normalize_login(raw_target)
    row = conn.execute(
        """SELECT * FROM verify_codes WHERE purpose = %s AND target = %s AND used_at IS NULL
            ORDER BY created_at DESC LIMIT 1 FOR UPDATE""", (purpose, target)).fetchone()
    if not row or row["expires_at"] <= now:
        raise ApiError(400, "code_expired", "Код устарел или не запрашивался. Отправьте новый.")
    if row["attempts"] >= settings.CODE_ATTEMPTS:
        raise ApiError(429, "code_attempts", "Слишком много неверных попыток. Отправьте новый код.")
    code = re.sub(r"\D", "", code if isinstance(code, str) else "")
    if not hmac.compare_digest(_code_hash(row["salt"], code), row["code_hash"]):
        attempts = row["attempts"] + 1
        conn.execute("UPDATE verify_codes SET attempts = %s WHERE id = %s", (attempts, row["id"]))
        conn.commit()  # неверную попытку сохраняем, хотя запрос закончится ошибкой
        left = settings.CODE_ATTEMPTS - attempts
        if left <= 0:
            raise ApiError(429, "code_attempts", "Слишком много неверных попыток. Отправьте новый код.")
        raise ApiError(400, "code_wrong", f"Неверный код. Осталось попыток: {left}.", attempts_left=left)
    conn.execute("UPDATE verify_codes SET used_at = %s WHERE id = %s", (now, row["id"]))
    # Есть ли аккаунт — говорим только после верного кода (совет Codex)
    user = find_user(conn, channel, target)
    if purpose == "signup" and user:
        raise ApiError(409, "account_exists", "Аккаунт с этим номером или email уже есть — войдите или восстановите пароль.")
    if purpose == "reset" and not user:
        raise ApiError(404, "no_account", "Аккаунта с этим номером или email нет — зарегистрируйтесь.")
    ticket = secrets.token_urlsafe(32)
    conn.execute("INSERT INTO verify_tickets (token_hash, purpose, channel, target, expires_at) VALUES (%s, %s, %s, %s, %s)",
                 (_token_hash(ticket), purpose, channel, target, now + timedelta(minutes=settings.TICKET_MINUTES)))
    return {"ticket": ticket, "channel": channel, "target": target}


def _take_ticket(conn, ticket, purpose: str, now: datetime) -> dict:
    """Билет используется один раз и только для своей цели и своего номера/email."""
    row = None
    if isinstance(ticket, str) and ticket:
        row = conn.execute("SELECT * FROM verify_tickets WHERE token_hash = %s AND purpose = %s FOR UPDATE",
                           (_token_hash(ticket), purpose)).fetchone()
    if not row or row["used_at"] or row["expires_at"] <= now:
        raise ApiError(400, "bad_ticket", "Подтверждение устарело — начните заново и получите новый код.")
    conn.execute("UPDATE verify_tickets SET used_at = %s WHERE token_hash = %s", (now, row["token_hash"]))
    return row


# ---------- Сессии ----------

def new_session(conn, user_id, now: datetime) -> str:
    token = secrets.token_urlsafe(32)
    conn.execute("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (%s, %s, %s, %s)",
                 (_token_hash(token), user_id, now + timedelta(days=settings.SESSION_DAYS), now))
    return token


def session_user(conn, token: str | None, now: datetime) -> dict | None:
    if not token:
        return None
    return conn.execute(
        """SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = %s AND s.expires_at > %s AND u.deleted_at IS NULL""",
        (_token_hash(token), now)).fetchone()


def require(conn, token: str | None, now: datetime, role: str | None = None) -> dict:
    """Пользователь сессии. Нет входа — 401; не та роль — 403."""
    user = session_user(conn, token, now)
    if not user:
        raise ApiError(401, "login_required", "Войдите, чтобы продолжить.")
    if role and user["role"] != role:
        text = "Это может только клиент. Вы вошли как зал." if role == "client" else "Это может только владелец зала."
        raise ApiError(403, "wrong_role", text)
    return user


def logout(conn, token: str | None) -> None:
    if token:
        conn.execute("DELETE FROM sessions WHERE token_hash = %s", (_token_hash(token),))


# ---------- Регистрация, вход, пароль ----------

def register(conn, body: dict, now: datetime) -> dict:
    from . import gym_owner  # здесь, чтобы не было кругового импорта
    t = _take_ticket(conn, body.get("ticket"), "signup", now)
    role = body.get("role")
    if role not in ("client", "gym"):
        raise ApiError(400, "bad_role", "Выберите: «Я клиент» или «У меня зал».")
    if find_user(conn, t["channel"], t["target"]):
        raise ApiError(409, "account_exists", "Аккаунт с этим номером или email уже есть — войдите.")
    password = password_rules(body.get("password"))
    first = clean_name(body.get("first_name"), "Имя")
    last = clean_name(body.get("last_name"), "Фамилия")
    birth_year = clean_birth_year(body.get("birth_year"), now) if role == "client" else None
    profile = clean_profile(body.get("profile")) if role == "client" else {}
    if body.get("consent") is not True:
        raise ApiError(400, "no_consent", "Отметьте согласие с условиями и политикой конфиденциальности.")
    gym_data = gym_owner.validate_gym(conn, body.get("gym"), now) if role == "gym" else None
    uid = uuid.uuid4()
    conn.execute(
        """INSERT INTO users (id, role, phone, email, password_hash, first_name, last_name, birth_year, profile,
                              consent_at, balance, created_at)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 0, %s)""",
        (uid, role, t["target"] if t["channel"] == "phone" else None, t["target"] if t["channel"] == "email" else None,
         hash_password(password), first, last, birth_year, Jsonb(profile), now, now))
    if gym_data:
        gym_owner.create_gym(conn, uid, gym_data, now)
    user = conn.execute("SELECT * FROM users WHERE id = %s", (uid,)).fetchone()
    return {"token": new_session(conn, uid, now), "user": user_out(user)}


def login(conn, raw_login, password, ip: str, now: datetime) -> dict:
    if _ip_count(conn, ip, "login_fail", now) >= settings.LOGIN_FAILS_PER_HOUR_IP:
        raise ApiError(429, "ip_limit", "Слишком много неверных входов с вашего адреса. Попробуйте через час.")
    try:
        channel, target = normalize_login(raw_login)
        user = find_user(conn, channel, target, lock=True)
    except ApiError:
        user = None
    if user and user["locked_until"] and user["locked_until"] > now:
        minutes = math.ceil((user["locked_until"] - now).total_seconds() / 60)
        raise ApiError(429, "locked", f"Слишком много неверных паролей. Вход закрыт ещё на {minutes} мин. "
                       "Можно восстановить пароль.", minutes=minutes)
    ok = check_password(password if isinstance(password, str) else "", user["password_hash"] if user else _dummy())
    if not (user and ok):
        conn.execute("INSERT INTO auth_events (kind, ip, at) VALUES ('login_fail', %s, %s)", (ip, now))
        if user:
            fails = user["failed_logins"] + 1
            if fails >= settings.LOGIN_ATTEMPTS:
                conn.execute("UPDATE users SET failed_logins = 0, locked_until = %s WHERE id = %s",
                             (now + timedelta(minutes=settings.LOCK_MINUTES), user["id"]))
                conn.commit()
                raise ApiError(429, "locked", f"{settings.LOGIN_ATTEMPTS} неверных паролей подряд: вход закрыт на "
                               f"{settings.LOCK_MINUTES} минут. Можно восстановить пароль.", minutes=settings.LOCK_MINUTES)
            conn.execute("UPDATE users SET failed_logins = %s WHERE id = %s", (fails, user["id"]))
        conn.commit()
        raise ApiError(401, "bad_login", "Неверный телефон, email или пароль.")
    conn.execute("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = %s", (user["id"],))
    return {"token": new_session(conn, user["id"], now), "user": user_out(user)}


def reset_password(conn, ticket, password, now: datetime) -> dict:
    t = _take_ticket(conn, ticket, "reset", now)
    user = find_user(conn, t["channel"], t["target"], lock=True)
    if not user:
        raise ApiError(404, "no_account", "Аккаунта с этим номером или email нет.")
    password = password_rules(password)
    conn.execute("UPDATE users SET password_hash = %s, failed_logins = 0, locked_until = NULL WHERE id = %s",
                 (hash_password(password), user["id"]))
    conn.execute("DELETE FROM sessions WHERE user_id = %s", (user["id"],))  # везде, где был вход, — выйти
    return {"token": new_session(conn, user["id"], now), "user": user_out(user)}


def change_password(conn, user: dict, token: str, old, new) -> dict:
    if not check_password(old if isinstance(old, str) else "", user["password_hash"]):
        raise ApiError(400, "bad_password", "Текущий пароль неверный.")
    new = password_rules(new)
    conn.execute("UPDATE users SET password_hash = %s WHERE id = %s", (hash_password(new), user["id"]))
    conn.execute("DELETE FROM sessions WHERE user_id = %s AND token_hash <> %s", (user["id"], _token_hash(token)))
    return {"ok": True}


def update_profile(conn, user: dict, body: dict, now: datetime) -> dict:
    first = clean_name(body.get("first_name", user["first_name"]), "Имя")
    last = clean_name(body.get("last_name", user["last_name"]), "Фамилия")
    if user["role"] == "client":
        year = clean_birth_year(body.get("birth_year", user["birth_year"]), now)
        profile = clean_profile(body.get("profile", user["profile"]))
    else:
        year, profile = None, {}
    row = conn.execute(
        """UPDATE users SET first_name = %s, last_name = %s, birth_year = %s, profile = %s WHERE id = %s RETURNING *""",
        (first, last, year, Jsonb(profile), user["id"])).fetchone()
    return user_out(row)


def delete_account(conn, user: dict, password, now: datetime) -> dict:
    """Стираем имя, телефон, email, год рождения и профиль. Брони, визиты и платежи остаются без личных данных."""
    from . import gym_owner
    if not check_password(password if isinstance(password, str) else "", user["password_hash"]):
        raise ApiError(400, "bad_password", "Пароль неверный — аккаунт не удалён.")
    if user["role"] == "gym":
        gym_owner.close_gyms_of(conn, user["id"])
    conn.execute(
        """UPDATE users SET phone = NULL, email = NULL, first_name = NULL, last_name = NULL, birth_year = NULL,
                  profile = '{}', password_hash = '!deleted', deleted_at = %s WHERE id = %s""",
        (now, user["id"]))
    conn.execute("DELETE FROM sessions WHERE user_id = %s", (user["id"],))
    return {"ok": True}
