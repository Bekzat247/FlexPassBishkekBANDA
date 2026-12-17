"""Настройки бэкенда: из переменных окружения или файла backend/.env (он не попадает в git)."""
import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
APP_DIR = BACKEND_DIR.parent                     # корень репозитория flexpass-backend: backend/, model/, data/
DATA_DIR = APP_DIR / "data"                      # JSON модели: залы-примеры, прогноз, метрики, каталог мест
MODEL_DIR = APP_DIR / "model"
SECRETS_DIR = BACKEND_DIR / ".secrets"           # коды доступа залов — только на этом компьютере


def _load_env_file(path: Path) -> None:
    """Простой разбор .env (KEY=VALUE), без лишних библиотек. Переменные окружения главнее."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_env_file(BACKEND_DIR / ".env")

DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql://flexpass@127.0.0.1:5432/flexpass")

# Папка runtime рядом с репозиторием: PostgreSQL, туннель, логи, резервные копии базы — не в git
RUNTIME_DIR = Path(os.environ.get("FLEXPASS_RUNTIME") or str(APP_DIR.parent / "runtime"))
BACKUP_DIR = RUNTIME_DIR / "backups"
BACKUP_KEEP = 7             # сколько последних копий базы хранить

# Бэкенд отдаёт только API. Сайт — отдельный репозиторий flexpass-frontend, он ходит сюда за данными.
# Откуда сайт может звать API из браузера: npm run dev (5173), npm run preview (4173)
# и любой адрес Cloudflare quick tunnel (…trycloudflare.com) — если сайт открыт через туннель.
CORS_ORIGINS = [o.strip() for o in os.environ.get(
    "FLEXPASS_CORS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
).split(",") if o.strip()]
CORS_ORIGIN_REGEX = os.environ.get("FLEXPASS_CORS_REGEX", r"https://[a-z0-9-]+\.trycloudflare\.com") or None

# Только для тестов и демонстрации: «сейчас» в Бишкеке, например 2026-12-15T14:20
FIXED_NOW = os.environ.get("FLEXPASS_NOW") or None

# ---------- Аккаунты (шаг 28, council/2026-12-16_0345_auth/decision.md) ----------
MIN_AGE = 16                # регистрация с 16 лет (год рождения)
PASSWORD_MIN = 8
SESSION_DAYS = 30           # сессия после входа; «Выйти» удаляет её сразу
CODE_MINUTES = 10           # код подтверждения действует 10 минут…
CODE_ATTEMPTS = 5           # …и даёт 5 попыток ввода
CODE_RESEND_SECONDS = 60    # новый код — не чаще раза в 60 секунд
CODE_PER_HOUR = 5           # и не больше 5 кодов в час на один номер или email
CODE_PER_HOUR_IP = 20       # и не больше 20 кодов в час с одного адреса
TICKET_MINUTES = 30         # после верного кода — 30 минут, чтобы закончить регистрацию
LOGIN_ATTEMPTS = 5          # 5 неверных паролей подряд…
LOCK_MINUTES = 15           # …— аккаунт закрыт на 15 минут
LOGIN_FAILS_PER_HOUR_IP = 30  # и не больше 30 неверных входов в час с одного адреса

# Письма с кодом: настоящий SMTP, если заданы SMTP_HOST, SMTP_USER, SMTP_PASSWORD (Gmail: пароль приложения).
# Не заданы — тестовый режим: письмо не уходит, код показывается на экране с пометкой.
SMTP_HOST = os.environ.get("SMTP_HOST", "")
SMTP_PORT = int(os.environ.get("SMTP_PORT") or 587)
SMTP_USER = os.environ.get("SMTP_USER", "")
SMTP_PASSWORD = os.environ.get("SMTP_PASSWORD", "")
SMTP_FROM = os.environ.get("SMTP_FROM", "") or SMTP_USER

# Документы залов (фото свидетельства и т. п.): только на этом компьютере, не в git, видит только команда
UPLOADS_DIR = RUNTIME_DIR / "uploads"
UPLOAD_MAX_BYTES = 5 * 1024 * 1024
DEMO_ACCOUNTS_FILE = SECRETS_DIR / "demo_accounts.json"
