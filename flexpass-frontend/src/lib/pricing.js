// Формула цены «как Яндекс Такси» (docs/SPEC.md §3).
// Только чистые функции: без DOM и без localStorage — их легко проверить (pricing.test.js, на сервере — backend/tests/test_pricing.py).
import {
  PRICING, FRESH_MINUTES, HOURS, CANCEL_FREE_MINUTES, LATE_CANCEL_REFUND, NO_SHOW_REFUND,
} from "./config.js";

// Цена визита при загрузке L (0…1). null — продажа закрыта (L ≥ 0.95).
// settings: { price_min, price_max } — цены зала (из gyms.json или настроек администратора).
export function visitPrice(gym, L, settings = gym) {
  const { lowLoad, highLoad, closeAt, roundTo } = PRICING;
  if (L >= closeAt) return null;
  const min = settings.price_min;
  const max = settings.price_max;
  let price;
  if (L <= lowLoad) price = min;
  else if (L >= highLoad) price = max;
  else price = min + (max - min) * (L - lowLoad) / (highLoad - lowLoad);
  return Math.round(price / roundTo) * roundTo;
}

// Сколько получает зал с визита (клиент этого не видит).
export function gymShare(price) {
  return Math.round(price * (1 - PRICING.commission));
}

// Отмена брони (§2.1 п.5). minutesLeft — сколько минут осталось до начала часа брони.
// Возвращает { refund, late }: сколько вернётся на баланс и поздняя ли это отмена.
// null — час уже начался, отменить нельзя.
export function cancelTerms(price, minutesLeft) {
  if (minutesLeft <= 0) return null;
  if (minutesLeft >= CANCEL_FREE_MINUTES) return { refund: price, late: false };
  return { refund: Math.round(price * LATE_CANCEL_REFUND), late: true };
}

// Неявка (§2.1 п.5): клиенту возвращается NO_SHOW_REFUND цены (50%)
export function noShowRefund(price) {
  return Math.round(price * NO_SHOW_REFUND);
}

// Какая часть цены брони остаётся у сервиса и делится «как за визит»: зал получает gymShare, мы — комиссию.
// refund — сколько вернули клиенту при отмене (хранится в брони).
export function keptPrice(price, status, refund = 0) {
  if (status === "arrived") return price;
  if (status === "no_show") return price - noShowRefund(price);
  if (status === "late_cancel") return price - refund;
  return 0; // «ожидает» и бесплатная отмена — залу ничего
}

// Почему продажа на час закрыта: "full" — зал полный, "gym" — час закрыт залом,
// "quota" — наши места на этот час кончились. null — продажа открыта.
export function closeReason(L, hour, settings, bookedCount = 0) {
  if (L >= PRICING.closeAt) return "full";
  if ((settings.closed_hours || []).includes(hour)) return "gym";
  if (bookedCount >= settings.max_our_per_hour) return "quota";
  return null;
}

// Закрыта ли продажа на час.
export function isClosed(L, hour, settings, bookedCount = 0) {
  return closeReason(L, hour, settings, bookedCount) !== null;
}

// «Мест мало» — загрузка выше highLoad (но продажа ещё открыта).
export function isAlmostFull(L) {
  return L >= PRICING.highLoad && L < PRICING.closeAt;
}

// Загрузка на текущий час и откуда она.
// dayForecast — массив load_pred на 16 часов (07–22) для сегодняшнего дня.
// peopleNow — { n, updated_at } от администратора или null.
// Возвращает { L, source: "gym" | "ai", minutesAgo }.
export function currentLoad(gym, hour, dayForecast, peopleNow, now) {
  if (peopleNow && peopleNow.updated_at) {
    // max(0, …): часы на телефоне администратора могут спешить на пару минут
    const minutesAgo = Math.max(0, Math.floor((now - new Date(peopleNow.updated_at)) / 60000));
    if (minutesAgo <= FRESH_MINUTES) {
      return { L: Math.min(1, peopleNow.n / gym.capacity), source: "gym", minutesAgo };
    }
  }
  const i = HOURS.indexOf(hour);
  return { L: i >= 0 ? dayForecast[i] : null, source: "ai", minutesAgo: null };
}
