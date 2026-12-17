"""FlexPass API (FastAPI). Запуск: python backend/manage.py serve — см. BACKEND.md.

Бэкенд отдаёт только API (/api/…, документация — /docs). Сайт — отдельный репозиторий flexpass-frontend:
он ходит сюда по адресу из своей настройки VITE_API_URL (на этом компьютере или через Cloudflare Tunnel).
"""
from datetime import date

from fastapi import Body, Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel

from . import auth, gym_owner, ml, notify, payments, services, settings, timeutil
from .db import get_conn
from .services import ApiError

app = FastAPI(title="FlexPass API", version="1.1.0",
              description="Маркетплейс спортзалов Бишкека: аккаунты, брони, кабинет зала, выплаты, карта.")
app.add_middleware(CORSMiddleware, allow_origins=settings.CORS_ORIGINS,
                   allow_origin_regex=settings.CORS_ORIGIN_REGEX, allow_credentials=False,
                   allow_methods=["GET", "POST", "PUT", "PATCH", "OPTIONS"],
                   allow_headers=["Authorization", "Content-Type", "ngrok-skip-browser-warning"])


@app.exception_handler(ApiError)
def api_error(_: Request, err: ApiError):
    return JSONResponse(status_code=err.status, content={"ok": False, "error": err.code, "message": err.message, **err.extra})


@app.exception_handler(RequestValidationError)
def bad_request(_: Request, err: RequestValidationError):
    # Без подробностей ввода: в них могут оказаться пароль или код
    fields = sorted({".".join(str(x) for x in e.get("loc", [])[1:]) for e in err.errors()})
    return JSONResponse(status_code=400, content={"ok": False, "error": "bad_request",
                                                  "message": "Проверьте поля: " + ", ".join(f for f in fields if f)})


def bearer(request: Request) -> str | None:
    value = request.headers.get("authorization", "")
    return value[7:].strip() if value.lower().startswith("bearer ") else None


def _viewer(request: Request, conn) -> dict | None:
    """Кто смотрит: пользователь сессии или None (без входа можно только смотреть)."""
    return auth.session_user(conn, bearer(request), timeutil.now())


def _user(request: Request, conn, role: str | None = None) -> dict:
    """Действие: нужен вход (401), а часто и нужная роль (403)."""
    return auth.require(conn, bearer(request), timeutil.now(), role)


def _own_gym(gym_id: str, request: Request, conn) -> dict:
    """Изменить зал может только его владелец. Чужой зал — 404, как будто его нет."""
    user = _user(request, conn, "gym")
    row = conn.execute("SELECT owner_id FROM gyms WHERE id = %s", (gym_id,)).fetchone()
    if not row or row["owner_id"] != user["id"]:
        raise ApiError(404, "no_gym", "Это не ваш зал.")
    return user


def _view_gym(gym_id: str, request: Request, conn) -> bool:
    """Смотреть кабинет: владелец — всё; зал-пример — все, «только просмотр» (True: скрыть коды и имена)."""
    user = _viewer(request, conn)
    gym = services._gym(conn, gym_id)
    if user and user["role"] == "gym" and gym["owner_id"] == user["id"]:
        return False
    if gym["is_demo"] and gym["status"] == "approved":
        return True
    if not user:
        raise ApiError(401, "login_required", "Войдите, чтобы открыть кабинет зала.")
    if user["role"] != "gym":
        raise ApiError(403, "wrong_role", "Кабинет зала — только для владельца зала.")
    raise ApiError(404, "no_gym", "Это не ваш зал.")


def _mask_week(week: dict) -> dict:
    """Пример кабинета без входа: коды настоящих броней не показываем."""
    for r in week["rows"]:
        if not r["is_synthetic"]:
            r["code"] = "FP-••••"
    return week


# ---------- Модели запросов ----------

class TariffIn(BaseModel):
    tariff: str


class BookingIn(BaseModel):
    gym_id: str
    date: date
    hour: int
    expected_price: int | None = None


class CodeRequest(BaseModel):
    purpose: str
    login: str
    lang: str = "ru"   # язык письма или SMS с кодом: ru, ky, en


class CodeCheck(BaseModel):
    purpose: str
    login: str
    code: str


class LoginIn(BaseModel):
    login: str
    password: str


class ResetIn(BaseModel):
    ticket: str
    password: str


class PasswordIn(BaseModel):
    old_password: str
    new_password: str


class DeleteIn(BaseModel):
    password: str


class CodeIn(BaseModel):
    code: str


class PeopleIn(BaseModel):
    n: int


class SettingsIn(BaseModel):
    price_min: int
    price_max: int
    max_our_per_hour: int
    closed_hours: list[int] = []


# ---------- Общие (смотреть можно без входа) ----------

@app.get("/api/health")
def health(conn=Depends(get_conn)):
    days = services._meta(conn, "forecast_days", "")
    return {"ok": True, "mode": "server", "db": "postgresql", "now": timeutil.now().isoformat(),
            "forecast_days": [d for d in days.split(",") if d], "send": notify.modes()}


@app.get("/api/site")
def site(request: Request, conn=Depends(get_conn)):
    return services.site(conn, _viewer(request, conn))


@app.get("/api/state")
def state(request: Request, conn=Depends(get_conn)):
    return services.public_state(conn, timeutil.now(), _viewer(request, conn))


@app.get("/api/places")
def places(conn=Depends(get_conn)):
    return services.places(conn)


# ---------- Аккаунт: код, регистрация, вход ----------

@app.post("/api/auth/code")
def auth_code(body: CodeRequest, request: Request, conn=Depends(get_conn)):
    return auth.request_code(conn, body.purpose, body.login, auth.client_ip(request), timeutil.now(), body.lang)


@app.post("/api/auth/verify")
def auth_verify(body: CodeCheck, conn=Depends(get_conn)):
    return auth.verify_code(conn, body.purpose, body.login, body.code, timeutil.now())


@app.post("/api/auth/register", status_code=201)
def auth_register(body: dict = Body(...), conn=Depends(get_conn)):
    return auth.register(conn, body, timeutil.now())


@app.post("/api/auth/login")
def auth_login(body: LoginIn, request: Request, conn=Depends(get_conn)):
    return auth.login(conn, body.login, body.password, auth.client_ip(request), timeutil.now())


@app.post("/api/auth/reset")
def auth_reset(body: ResetIn, conn=Depends(get_conn)):
    return auth.reset_password(conn, body.ticket, body.password, timeutil.now())


@app.post("/api/auth/logout")
def auth_logout(request: Request, conn=Depends(get_conn)):
    auth.logout(conn, bearer(request))
    return {"ok": True}


@app.get("/api/me")
def me(request: Request, conn=Depends(get_conn)):
    return services.me(conn, _user(request, conn), timeutil.now())


@app.patch("/api/me")
def update_me(request: Request, body: dict = Body(...), conn=Depends(get_conn)):
    return auth.update_profile(conn, _user(request, conn), body, timeutil.now())


@app.post("/api/me/password")
def change_password(body: PasswordIn, request: Request, conn=Depends(get_conn)):
    return auth.change_password(conn, _user(request, conn), bearer(request), body.old_password, body.new_password)


@app.post("/api/me/delete")
def delete_me(body: DeleteIn, request: Request, conn=Depends(get_conn)):
    return auth.delete_account(conn, _user(request, conn), body.password, timeutil.now())


# ---------- Клиент ----------

# Пополнение — только через платёж (payments.py): баланс растёт, когда провайдер сообщил «оплачен»
@app.post("/api/payments", status_code=201)
def create_payment(request: Request, body: dict = Body(...), conn=Depends(get_conn)):
    return payments.create(conn, _user(request, conn, "client"), body, timeutil.now())


@app.get("/api/payments/{payment_id}")
def get_payment(payment_id: str, request: Request, conn=Depends(get_conn)):
    return payments.get(conn, _user(request, conn, "client"), payment_id)


@app.post("/api/payments/{payment_id}/test-confirm")
def test_confirm_payment(payment_id: str, request: Request, body: dict = Body(...), conn=Depends(get_conn)):
    """Тестовая страница провайдера: «Оплатить» ({"result": "pay"}) или «Отмена» ({"result": "cancel"})."""
    return payments.test_confirm(conn, _user(request, conn, "client"), payment_id, body.get("result"), timeutil.now())


@app.get("/api/me/payments")
def my_payments(request: Request, conn=Depends(get_conn)):
    return {"payments": payments.history(conn, _user(request, conn, "client"))}


@app.post("/api/me/tariff")
def tariff(body: TariffIn, request: Request, conn=Depends(get_conn)):
    return services.choose_tariff(conn, _user(request, conn, "client"), body.tariff)


@app.post("/api/bookings", status_code=201)
def book(body: BookingIn, request: Request, conn=Depends(get_conn)):
    return services.book(conn, _user(request, conn, "client"), body.gym_id, body.date, body.hour, body.expected_price,
                         timeutil.now())


@app.post("/api/bookings/{code}/cancel")
def cancel(code: str, request: Request, conn=Depends(get_conn)):
    return services.cancel(conn, _user(request, conn, "client"), code.upper(), timeutil.now())


# ---------- Свой зал (владелец) ----------

@app.get("/api/gym/me")
def my_gym(request: Request, conn=Depends(get_conn)):
    user = _user(request, conn, "gym")
    gym = gym_owner.owned_gym(conn, user)
    return {"gym": services.gym_out(gym), "settings": services.settings_out(gym),
            "legal": gym_owner.legal_out(conn, gym["id"])}


@app.put("/api/gym/me/profile")
def my_gym_profile(request: Request, body: dict = Body(...), conn=Depends(get_conn)):
    user = _user(request, conn, "gym")
    if gym_owner.owned_gym(conn, user)["is_demo"]:
        raise ApiError(409, "example", "Это зал-пример: его данные не меняются. Цены и места — во вкладке «Настройки».")
    return gym_owner.update_gym(conn, user, body)


@app.post("/api/gym/me/document")
async def my_gym_document(request: Request, conn=Depends(get_conn)):
    """Тело запроса — сам файл (JPG, PNG или PDF до 5 МБ). Файл сохраняется только на этом компьютере."""
    user = _user(request, conn, "gym")
    if int(request.headers.get("content-length") or 0) > settings.UPLOAD_MAX_BYTES:
        raise ApiError(413, "too_big", "Файл больше 5 МБ.")
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > settings.UPLOAD_MAX_BYTES:
            raise ApiError(413, "too_big", "Файл больше 5 МБ.")
    return gym_owner.save_document(conn, user, bytes(data), timeutil.now())


# ---------- Кабинет зала: смотреть — владелец или пример; менять — только владелец ----------

@app.get("/api/admin/gyms/{gym_id}/bookings")
def gym_bookings(gym_id: str, request: Request, conn=Depends(get_conn)):
    preview = _view_gym(gym_id, request, conn)
    return {"bookings": services.gym_bookings(conn, gym_id, timeutil.now(), preview=preview), "preview": preview}


@app.post("/api/admin/gyms/{gym_id}/checkin")
def check_in(gym_id: str, body: CodeIn, request: Request, conn=Depends(get_conn)):
    _own_gym(gym_id, request, conn)
    return services.check_in(conn, gym_id, body.code, timeutil.now())


@app.post("/api/admin/gyms/{gym_id}/people")
def people(gym_id: str, body: PeopleIn, request: Request, conn=Depends(get_conn)):
    _own_gym(gym_id, request, conn)
    return services.set_people(conn, gym_id, body.n, timeutil.now())


@app.put("/api/admin/gyms/{gym_id}/settings")
def save_settings(gym_id: str, body: SettingsIn, request: Request, conn=Depends(get_conn)):
    _own_gym(gym_id, request, conn)
    return services.save_settings(conn, gym_id, body.model_dump())


@app.post("/api/admin/gyms/{gym_id}/settings/reset")
def reset_settings(gym_id: str, request: Request, conn=Depends(get_conn)):
    _own_gym(gym_id, request, conn)
    return services.reset_settings(conn, gym_id)


@app.get("/api/admin/gyms/{gym_id}/dashboard")
def dashboard(gym_id: str, request: Request, conn=Depends(get_conn)):
    _view_gym(gym_id, request, conn)
    return services.dashboard(conn, gym_id, timeutil.now())


def _week(week: str | None) -> date:
    if not week:
        return timeutil.now().date()
    try:
        return date.fromisoformat(week)
    except ValueError:
        raise ApiError(400, "bad_week", "Неделя — дата в формате ГГГГ-ММ-ДД.")


@app.get("/api/admin/gyms/{gym_id}/payouts")
def payouts(gym_id: str, request: Request, week: str | None = None, conn=Depends(get_conn)):
    preview = _view_gym(gym_id, request, conn)
    w = services.payout_week(conn, gym_id, _week(week), timeutil.now())
    return _mask_week(w) if preview else w


@app.get("/api/admin/gyms/{gym_id}/payouts/history")
def payout_history(gym_id: str, request: Request, conn=Depends(get_conn)):
    _view_gym(gym_id, request, conn)
    return {"weeks": services.payout_history(conn, gym_id, timeutil.now())}


@app.get("/api/admin/gyms/{gym_id}/payouts.csv")
def payouts_csv(gym_id: str, request: Request, week: str | None = None, conn=Depends(get_conn)):
    preview = _view_gym(gym_id, request, conn)
    w = services.payout_week(conn, gym_id, _week(week), timeutil.now())
    if preview:
        _mask_week(w)
    return Response(services.payout_csv(w), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="flexpass-vyplaty-{gym_id}-{w["from"]}.csv"'})


@app.post("/api/admin/model/reload")
def model_reload(request: Request, conn=Depends(get_conn)):
    """Перечитать прогноз и посещаемость из файлов модели. Только с этого компьютера, не через туннель."""
    local = request.client and request.client.host in ("127.0.0.1", "::1", "testclient")
    if not local or "cf-connecting-ip" in request.headers or "x-forwarded-for" in request.headers:
        raise ApiError(403, "local_only", "Обновлять модель можно только на компьютере с бэкендом.")
    return {"forecast_rows": ml.load_forecasts(conn), "attendance_rows": ml.load_attendance(conn)}


# ---------- Данные модели для сайта ----------
# Сайт (репозиторий flexpass-frontend) берёт всё через API. Здесь — файлы модели для вкладки «Прогноз AI»:
# точность, проверка на прошлой неделе, оценка на месяц, проверка на открытых данных. Только этот список.
MODEL_FILES = ("metrics", "metrics_public", "test_week", "test_public", "month_estimate", "feature_importance")


@app.get("/api/model/{name}")
def model_file(name: str):
    if name not in MODEL_FILES:
        raise ApiError(404, "not_found", "Нет такого файла модели.")
    path = settings.DATA_DIR / f"{name}.json"
    if not path.exists():
        raise ApiError(404, "not_found", "Файл модели ещё не посчитан: python backend/manage.py refresh-model.")
    return Response(path.read_bytes(), media_type="application/json", headers={"Cache-Control": "no-cache"})


@app.get("/", include_in_schema=False)
def root():
    """Бэкенд отдаёт только API. Сайт — отдельный репозиторий flexpass-frontend."""
    return {"ok": True, "service": "FlexPass API", "docs": "/docs", "health": "/api/health"}
