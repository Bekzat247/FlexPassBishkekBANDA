-- Схема базы FlexPass (PostgreSQL 14+). Создаётся командой: python backend/manage.py init-db
-- Поле source / is_synthetic в каждой таблице с данными говорит, откуда они:
--   verified  — проверено по открытому источнику (ссылка рядом);
--   estimated — оценка команды с допущениями;
--   synthetic — смоделировано (демо), не реальные данные.

CREATE TABLE IF NOT EXISTS meta (
    key   text PRIMARY KEY,
    value text NOT NULL
);

-- Аккаунты (шаг 28): клиенты и владельцы залов. Пароль — только хэш scrypt с солью.
-- Телефон (+996XXXXXXXXX) и email (нижний регистр) нормализуются до записи. Удалённый аккаунт:
-- личные данные стёрты, deleted_at заполнено, строка остаётся (на неё ссылаются брони и платежи).
CREATE TABLE IF NOT EXISTS users (
    id            uuid PRIMARY KEY,
    role          text NOT NULL CHECK (role IN ('client', 'gym')),
    phone         text UNIQUE,
    email         text,
    password_hash text NOT NULL,
    first_name    text,
    last_name     text,
    birth_year    integer,
    profile       jsonb NOT NULL DEFAULT '{}',
    consent_at    timestamptz,
    balance       integer NOT NULL DEFAULT 0 CHECK (balance >= 0),
    tariff        text NOT NULL DEFAULT 'none',
    failed_logins integer NOT NULL DEFAULT 0,
    locked_until  timestamptz,
    is_demo       boolean NOT NULL DEFAULT false,
    created_at    timestamptz NOT NULL DEFAULT now(),
    deleted_at    timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (lower(email));

-- Сессии после входа: в базе только SHA-256 токена
CREATE TABLE IF NOT EXISTS sessions (
    token_hash text PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Коды подтверждения (6 цифр): в базе только sha256(соль:код)
CREATE TABLE IF NOT EXISTS verify_codes (
    id         bigserial PRIMARY KEY,
    purpose    text NOT NULL CHECK (purpose IN ('signup', 'reset')),
    channel    text NOT NULL CHECK (channel IN ('phone', 'email')),
    target     text NOT NULL,
    salt       text NOT NULL,
    code_hash  text NOT NULL,
    attempts   integer NOT NULL DEFAULT 0,
    expires_at timestamptz NOT NULL,
    used_at    timestamptz,
    ip         text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS verify_codes_target ON verify_codes (target, created_at);

-- «Билет» после верного кода: одноразовый, привязан к номеру/email и цели, живёт 30 минут
CREATE TABLE IF NOT EXISTS verify_tickets (
    token_hash text PRIMARY KEY,
    purpose    text NOT NULL,
    channel    text NOT NULL,
    target     text NOT NULL,
    expires_at timestamptz NOT NULL,
    used_at    timestamptz
);

-- Неверные входы и отправка кодов по адресу (IP) — для лимитов
CREATE TABLE IF NOT EXISTS auth_events (
    id   bigserial PRIMARY KEY,
    kind text NOT NULL,
    ip   text NOT NULL,
    at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_events_ip ON auth_events (ip, kind, at);

-- Залы, в которых можно бронировать: примеры (gyms.json, синтетика) и залы, которые зарегистрировались сами.
-- Клиенты видят только status = 'approved'. Новый зал — 'pending', пока его не проверит команда
-- (python backend/manage.py approve-gym <id>). Прогноза своего у нового зала нет: forecast_from — похожий пример.
CREATE TABLE IF NOT EXISTS gyms (
    id                text PRIMARY KEY,
    name              text NOT NULL,
    district          text NOT NULL,
    class             text NOT NULL CHECK (class IN ('standard', 'advanced', 'premium')),
    type              text NOT NULL,
    capacity          integer NOT NULL CHECK (capacity > 0),
    monthly_som       integer,
    price_min         integer NOT NULL CHECK (price_min > 0),
    price_max         integer NOT NULL CHECK (price_max >= price_min),
    max_our_per_hour  integer NOT NULL CHECK (max_our_per_hour >= 0),
    closed_hours      integer[] NOT NULL DEFAULT '{}',
    default_price_min integer NOT NULL,
    default_price_max integer NOT NULL,
    default_max_our   integer NOT NULL,
    open_hour         integer NOT NULL DEFAULT 7,
    close_hour        integer NOT NULL DEFAULT 22,
    is_demo           boolean NOT NULL DEFAULT true,
    source            text NOT NULL DEFAULT 'synthetic',
    owner_id          uuid REFERENCES users (id) ON DELETE SET NULL,
    status            text NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'rejected', 'closed')),
    forecast_from     text,
    address           text,
    place_id          text,
    memberships       jsonb NOT NULL DEFAULT '[]',
    lat               double precision,
    lon               double precision,
    created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gyms_owner ON gyms (owner_id);

-- Юридические данные зала: видит владелец и команда. Фото документа — файл в runtime/uploads/ (не в git, не в API).
CREATE TABLE IF NOT EXISTS gym_legal (
    gym_id          text PRIMARY KEY REFERENCES gyms (id) ON DELETE CASCADE,
    org_name        text NOT NULL,
    inn             text NOT NULL,
    license_no      text,
    doc_file        text,
    doc_uploaded_at timestamptz
);

-- Каталог настоящих мест (public/data/catalog.json): OpenStreetMap (ODbL) и места со слов самих мест.
-- Только факты: цифр (загрузки, цен) нет — места не подключены к FlexPass.
DROP TABLE IF EXISTS real_gyms;
CREATE TABLE IF NOT EXISTS places (
    id            text PRIMARY KEY,
    osm           text,
    name          text NOT NULL,
    category      text NOT NULL CHECK (category IN ('fitness', 'yoga', 'pilates')),
    address       text,
    phone         text,
    website       text,
    instagram     text,
    opening_hours text,
    lat           double precision NOT NULL,
    lon           double precision NOT NULL,
    source        text NOT NULL CHECK (source IN ('osm', 'manual')),
    source_url    text,
    fetched_at    date
);

-- Прогноз загрузки от модели (model/train.py → public/data/forecast.json)
CREATE TABLE IF NOT EXISTS forecasts (
    gym_id      text NOT NULL REFERENCES gyms (id) ON DELETE CASCADE,
    day         date NOT NULL,
    hour        integer NOT NULL,
    load_pred   real NOT NULL,
    load_actual real,
    PRIMARY KEY (gym_id, day, hour)
);

-- История посещаемости по часам (синтетика генератора model/generate_synthetic.py)
CREATE TABLE IF NOT EXISTS attendance_hourly (
    gym_id text NOT NULL REFERENCES gyms (id) ON DELETE CASCADE,
    ts     timestamp NOT NULL,
    people integer NOT NULL,
    load   real NOT NULL,
    source text NOT NULL DEFAULT 'synthetic',
    PRIMARY KEY (gym_id, ts)
);

CREATE TABLE IF NOT EXISTS balance_tx (
    id           bigserial PRIMARY KEY,
    client_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    amount       integer NOT NULL,
    kind         text NOT NULL CHECK (kind IN ('start', 'topup', 'tariff', 'booking', 'refund', 'no_show_refund')),
    booking_code text,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bookings (
    code          text PRIMARY KEY,
    gym_id        text NOT NULL REFERENCES gyms (id) ON DELETE CASCADE,
    client_id     uuid REFERENCES users (id) ON DELETE SET NULL,
    day           date NOT NULL,
    hour          integer NOT NULL,
    price         integer NOT NULL CHECK (price > 0),
    status        text NOT NULL CHECK (status IN ('pending', 'arrived', 'cancelled', 'late_cancel', 'no_show')),
    refund        integer NOT NULL DEFAULT 0,
    created_at    timestamptz NOT NULL DEFAULT now(),
    checked_in_at timestamptz,
    cancelled_at  timestamptz,
    settled_at    timestamptz,
    is_synthetic  boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS bookings_slot ON bookings (gym_id, day, hour);
CREATE INDEX IF NOT EXISTS bookings_client ON bookings (client_id);
CREATE INDEX IF NOT EXISTS bookings_pending ON bookings (status, day) WHERE status = 'pending';

-- «Сейчас в зале N» от администратора
CREATE TABLE IF NOT EXISTS people_now (
    gym_id     text PRIMARY KEY REFERENCES gyms (id) ON DELETE CASCADE,
    n          integer NOT NULL CHECK (n >= 0),
    updated_at timestamptz NOT NULL
);

-- Выплаты залам раз в неделю (пн–вс). Закрытые недели — здесь, текущая считается на лету.
CREATE TABLE IF NOT EXISTS payouts (
    gym_id       text NOT NULL REFERENCES gyms (id) ON DELETE CASCADE,
    week_start   date NOT NULL,
    visits       integer NOT NULL,
    gross        integer NOT NULL,
    kept         integer NOT NULL,
    gym_share    integer NOT NULL,
    commission   integer NOT NULL,
    status       text NOT NULL CHECK (status IN ('paid', 'pending')),
    paid_at      date,
    is_synthetic boolean NOT NULL DEFAULT false,
    PRIMARY KEY (gym_id, week_start)
);

-- Цифры рынка для страницы «Инвесторам» больше не храним (шаг 29: они в docs/PITCH_DATA.md)
DROP TABLE IF EXISTS market_metrics;

-- Пополнения баланса через платёжного провайдера (шаг 31, backend/app/payments.py). Баланс растёт только
-- при статусе 'paid'. Данных карты здесь нет и не будет: карту вводят только на странице банка.
CREATE TABLE IF NOT EXISTS payments (
    id          uuid PRIMARY KEY,
    no          bigserial UNIQUE,                       -- номер чека: FP-000123
    client_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,   -- аккаунт не удаляем, а обезличиваем
    amount      integer NOT NULL CHECK (amount > 0),
    bonus       integer NOT NULL DEFAULT 0 CHECK (bonus >= 0),
    tariff      text,                                   -- пакет (start / active / premium) или NULL — своя сумма
    method      text NOT NULL CHECK (method IN ('card', 'wallet')),
    status      text NOT NULL CHECK (status IN ('created', 'paid', 'cancelled', 'error')),
    provider    text NOT NULL,                          -- 'test' — банк не подключён, деньги не списываются
    created_at  timestamptz NOT NULL,
    paid_at     timestamptz,
    finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS payments_client ON payments (client_id, created_at);
ALTER TABLE balance_tx ADD COLUMN IF NOT EXISTS payment_id uuid;
