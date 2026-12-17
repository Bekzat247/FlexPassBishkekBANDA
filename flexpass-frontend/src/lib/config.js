// Все параметры платформы в одном месте (docs/SPEC.md §3, §4, §7).
// Подписи (классы, виды, тарифы…) переводятся в момент чтения: labels() и getters из src/i18n.
import { labels, t } from "../i18n/index.js";

// Режим сайта: сервер (FastAPI + PostgreSQL) включается при доступном API; только ?api=off
// (см. lib/api.js) включает демо-режим, иначе недоступный API показывает ошибку вместо демо-данных.

// Формула цены
export const PRICING = {
  commission: 0.20,  // комиссия сервиса: видит только зал
  lowLoad: 0.30,     // загрузка ниже → минимальная цена зала
  highLoad: 0.85,    // загрузка выше → максимальная цена, «мест мало»
  closeAt: 0.95,     // загрузка выше → продажа закрыта
  roundTo: 10,       // округление цены, сом
};

export const FRESH_MINUTES = 60;  // «сейчас в зале N» действует 60 минут, потом снова прогноз AI

export const HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];
export const DAY_HOURS = [11, 12, 13, 14, 15, 16, 17];  // «дневные» часы для тарифов и метрик

// Цвет загрузки: зелёный < 40%, жёлтый 40–75%, красный > 75%
export const LOAD_LEVELS = { green: 0.40, red: 0.75 };

// Подсказка «Дешевле в 14:00»: смотрим 6 часов вперёд, показываем, если дешевле хотя бы на 10%
export const HINT = { hoursAhead: 6, minSaving: 0.10 };

// Отмена брони (docs/SPEC.md §2.1 п.5). Кнопка «Отменить» есть до начала часа брони.
export const CANCEL_FREE_MINUTES = 60;  // за 60 минут до начала и раньше — бесплатно, 100% на баланс
export const LATE_CANCEL_REFUND = 0.5;  // позже — 50% на баланс, остальное делится как за визит
export const NO_SHOW_REFUND = 0.5;      // не пришёл и не отменил — 50% на баланс (решение команды 15.12)
export const START_BALANCE = 1500;

// Тарифы (§4): платишь pay, на баланс приходит pay × (1 + bonus)
// name и note — на языке сайта (t() при чтении); note у пакетов — «остаток не сгорает»
const tariff = (id, pay, bonus, classes) => ({
  id, pay, bonus, classes,
  get name() { return t(`tariff.${id}`); },
  get note() { return t(id === "none" ? "tariff.noneNote" : "tariff.rollover"); },
});
export const TARIFFS = [
  tariff("none", 0, 0, ["standard", "advanced", "premium"]),
  tariff("start", 2500, 0.05, ["standard"]),
  tariff("active", 4000, 0.10, ["standard", "advanced"]),
  tariff("premium", 7000, 0.15, ["standard", "advanced", "premium"]),
];

// Подписи для интерфейса (ru.json / ky.json / en.json)
export const CLASS_NAMES = labels("class", ["standard", "advanced", "premium"]);
export const TYPE_NAMES = labels("type", ["gym", "pool", "yoga", "boxing", "dance", "pilates", "gym_pool"]);
// Категория каталога по виду зала (как CATEGORIES в backend/app/gym_owner.py): фитнес, йога, пилатес.
// Фильтры «Залов», карты и интересы профиля — по категории.
export const CATEGORY_OF_TYPE = { gym: "fitness", gym_pool: "fitness", pool: "fitness", boxing: "fitness", dance: "fitness",
  yoga: "yoga", pilates: "pilates" };
export const categoryOf = (gym) => gym.category || CATEGORY_OF_TYPE[gym.type] || "fitness";

// Аккаунт (шаг 28): районы Бишкека и фитнес-профиль клиента — те же значения, что в backend/app/auth.py.
// Здоровье, вес, рост не собираем.
// Район хранится по-русски (так его знает бэкенд), на экран — districtName(d) на языке сайта.
export const DISTRICTS = ["Центр", "Золотой квадрат", "Джал", "Асанбай", "Восток-5", "Аламедин-1", "7 мкр", "11 мкр", "Другой"];
export const districtName = (d) => (d && DISTRICTS.includes(d) ? t(`district.${d}`) : d || "");
export const GOALS = labels("goal", ["fit", "strength", "endurance", "flexibility", "stress"]);
export const INTERESTS = labels("interest", ["fitness", "yoga", "pilates"]);
export const TIMES = labels("time", ["morning", "day", "evening"]);
export const CATEGORIES = labels("category", ["fitness", "yoga", "pilates"]);
export const PASSWORD_MIN = 8;
export const MIN_AGE = 16;
