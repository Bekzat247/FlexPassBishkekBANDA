// Расчёты страницы «Клиент» (без разметки): один час зала, ближайшие часы, «AI советует» (с учётом профиля),
// свободные окна недели, отмена брони. Почти всё зависит от данных сайта (site) и времени в Бишкеке (clock),
// поэтому функции собраны в clientLogic(site, clock) — страница создаёт его при каждой перерисовке.
import {
  HOURS, DAY_HOURS, HINT, TARIFFS, CANCEL_FREE_MINUTES, LATE_CANCEL_REFUND, NO_SHOW_REFUND, categoryOf,
} from "../../lib/config.js";
import { visitPrice, closeReason, isAlmostFull, currentLoad, cancelTerms, noShowRefund } from "../../lib/pricing.js";
import * as store from "../../lib/store.js";
import { som, weekday } from "../../lib/format.js";
import { labels, t } from "../../i18n/index.js";

// Почему час купить нельзя — подпись на кнопке часа (переводится в момент чтения)
export const REASON_TEXT = labels("client.reason", ["full", "gym", "quota", "past"]);
// Статус брони → ключ подписи и цвет значка
export const STATUS = {
  pending: ["client.status.pending", "yellow"], arrived: ["client.status.arrived", "green"],
  cancelled: ["client.status.cancelled", "grey"], late_cancel: ["client.status.late_cancel", "grey"],
  no_show: ["client.status.no_show", "red"],
};

// Правило отмены (§2.1 п.5) — текст собираем из чисел в config.js, чтобы он не разошёлся с расчётом
export const pctOf = (x) => `${Math.round(x * 100)}%`;
export const freeText = () => (CANCEL_FREE_MINUTES === 60 ? t("client.cancel.freeHour") : t("client.cancel.freeMin", { n: CANCEL_FREE_MINUTES }));
export const cancelRule = () => t("client.cancelRule", {
  free: freeText(),
  late: pctOf(LATE_CANCEL_REFUND),
  noShow: NO_SHOW_REFUND ? t("client.noShowBack", { pct: pctOf(NO_SHOW_REFUND) }) : t("client.noShowNone"),
});

// Тариф клиента
export const currentTariff = () => TARIFFS.find((x) => x.id === store.tariff());

// Сколько минут до начала часа брони (дни «сегодня» и «завтра» берём из прогноза)
export function minutesUntil(site, clock, b) {
  const dayIndex = b.date === site.today ? 0 : b.date === site.tomorrow ? 1 : b.date < site.today ? -99 : 99;
  return (dayIndex * 24 + b.hour - clock.hour) * 60 - clock.minute;
}

// До какого времени отмена бесплатная: «17:00»
function freeUntil(b) {
  const m = b.hour * 60 - CANCEL_FREE_MINUTES;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

// Пометка под бронью в «Мои визиты»: сколько вернётся или вернулось. left — минут до начала.
export function visitNote(b, status, left) {
  if (status === "pending" && left >= CANCEL_FREE_MINUTES) return t("client.note.freeUntil", { time: freeUntil(b) });
  if (status === "pending" && left > 0) {
    return t("client.note.late", { min: left, pct: pctOf(LATE_CANCEL_REFUND), sum: som(cancelTerms(b.price, left).refund) });
  }
  if (status === "late_cancel") return t("client.note.lateDone", { refund: som(b.refund), price: som(b.price) });
  if (status === "cancelled") return t("client.note.cancelled", { sum: som(b.refund ?? b.price) });
  if (status === "no_show") {
    return t("client.note.noShow", { refund: som(b.refund ?? noShowRefund(b.price)), price: som(b.price), pct: pctOf(NO_SHOW_REFUND) });
  }
  return "";
}

// Условия отмены брони b, если до её начала left минут: { refund, late } или null — отменить нельзя.
export function cancelTermsOf(b, left) {
  if (!b || b.status !== "pending") return null;
  return cancelTerms(b.price, left);
}

// Фитнес-профиль: интересы — категории залов (фитнес, йога, пилатес), часы — TIMES в config.js
const INTEREST_WORD = labels("client.why", ["fitness", "yoga", "pilates"]);
const TIME_HOURS = { morning: [7, 10], day: [11, 16], evening: [17, 22] };

// Часы, когда зал не работает (open_hour — первый час, close_hour — начало последнего)
export const closedByHours = (gym) => HOURS.filter((h) => h < (gym.open_hour ?? 7) || h > (gym.close_hour ?? 22));

export function clientLogic(site, clock) {
  const gymById = (id) => site.gyms.find((g) => g.id === id);
  const isOpenNow = () => HOURS.includes(clock.hour);
  // «сегодня», «завтра» или «Пн» — рядом всегда дата
  const dayWord = (day) => (day === site.today ? t("client.day.today") : day === site.tomorrow ? t("client.day.tomorrow") : weekday(day));
  // Дни прогноза, начиная с сегодняшнего; бронировать можно только сегодня и завтра
  const weekDays = () => site.forecast.days.filter((d) => d >= site.today);
  const canBook = (day) => day === site.today || day === site.tomorrow;

  // ---------- Один час зала: загрузка, цена, открыта ли продажа ----------

  // Сколько наших броней на этот час (отменённые место не занимают)
  function bookedCount(gymId, day, hour) {
    return store.bookings().filter((b) => b.gym_id === gymId && b.date === day && b.hour === hour && !store.isCancelled(b)).length;
  }

  function slot(gym, day, hour) {
    const settings = store.gymSettings(gym);
    const preds = site.forecast.gyms[gym.id][day].load_pred;
    const isToday = day === site.today;
    // Будущие часы — прогноз; текущий — «сейчас в зале» от администратора, если свежее 60 минут
    let load = { L: preds[HOURS.indexOf(hour)], source: "ai", minutesAgo: null };
    if (isToday && hour === clock.hour) load = currentLoad(gym, hour, preds, store.peopleNow(gym.id), clock.now);
    const past = isToday && hour < clock.hour;
    const closed = { ...settings, closed_hours: [...settings.closed_hours, ...closedByHours(gym)] };
    const reason = past ? "past" : closeReason(load.L, hour, closed, bookedCount(gym.id, day, hour));
    return {
      gym, day, hour, ...load,
      price: visitPrice(gym, load.L, settings),
      reason, open: reason === null, almostFull: isAlmostFull(load.L),
    };
  }

  // Часы, которые ещё можно купить: сегодня с текущего часа, потом завтра
  function upcomingSlots(gym) {
    const list = HOURS.filter((h) => h >= clock.hour).map((h) => slot(gym, site.today, h));
    if (site.tomorrow) list.push(...HOURS.map((h) => slot(gym, site.tomorrow, h)));
    return list;
  }

  // Подсказка «Дешевле в 14:00 — 210 сом»: самый дешёвый час в ближайшие 6 часов, если дешевле на 10%+
  function cheaperSoon(gym, now) {
    let best = null;
    for (let h = clock.hour + 1; h <= clock.hour + HINT.hoursAhead; h++) {
      if (!HOURS.includes(h)) break;
      const s = slot(gym, site.today, h);
      if (s.open && (!best || s.price < best.price)) best = s;
    }
    return best && best.price <= now.price * (1 - HINT.minSaving) ? best : null;
  }

  // ---------- Список залов ----------

  // Залы под выбранные фильтры (без учёта тарифа)
  function filteredGyms(filters) {
    const { district: d, class: c, category: k } = filters;
    return site.gyms.filter((g) => (!d || g.district === d) && (!c || g.class === c) && (!k || categoryOf(g) === k));
  }

  // По чему сортировать: «Дешевле сейчас» — цена, «Меньше людей» — загрузка
  function sortKey(gym, mode) {
    const s = isOpenNow() ? slot(gym, site.today, clock.hour) : upcomingSlots(gym).find((x) => x.open);
    if (!s) return Infinity;
    if (mode === "cheap") return s.open ? s.price : Infinity;
    return s.L;
  }

  // ---------- AI советует (docs/SCALE.md, часть B) ----------

  // Часы на ближайшие 24 часа, начиная со следующего часа (успеть доехать), по порядку времени
  function next24h(gym) {
    const today = HOURS.filter((h) => h > clock.hour).map((h) => slot(gym, site.today, h));
    const tomorrow = site.tomorrow ? HOURS.filter((h) => h <= clock.hour).map((h) => slot(gym, site.tomorrow, h)) : [];
    return [...today, ...tomorrow];
  }

  // 3 лучших варианта: у каждого зала (тариф + фильтры клиента) берём лучший час, потом 3 лучших зала.
  // Оценка = цена ÷ самая высокая цена среди вариантов + загрузка (0–1). Чем меньше, тем лучше:
  // дешевле и меньше людей. Профиль клиента (шаг 28) сдвигает оценку: удобное время −0,2, свой район −0,15;
  // интересы (фитнес, йога, пилатес) оставляют только такие залы, если они есть. При равной оценке — что раньше.
  // У каждого варианта why — почему он подходит по профилю: ["йога", "днём", "ваш район"].
  function adviceOptions(filters, profile = null) {
    const tariff = currentTariff();
    let gyms = filteredGyms(filters).filter((g) => tariff.classes.includes(g.class));
    const wanted = profile?.interests || [];
    const liked = gyms.filter((g) => wanted.includes(categoryOf(g)));
    if (liked.length) gyms = liked;
    const open = gyms.flatMap(next24h).filter((x) => x.open);
    if (!open.length) return [];
    const maxPrice = Math.max(...open.map((x) => x.price));
    const goodTime = (x) => (profile?.times || []).some((time) => x.hour >= TIME_HOURS[time][0] && x.hour <= TIME_HOURS[time][1]);
    const nearby = (x) => Boolean(profile?.district) && x.gym.district === profile.district;
    const score = (x) => x.price / maxPrice + x.L - (goodTime(x) ? 0.2 : 0) - (nearby(x) ? 0.15 : 0);
    const best = new Map(); // зал → лучший час
    for (const x of open) {
      if (!best.has(x.gym.id) || score(x) < score(best.get(x.gym.id))) best.set(x.gym.id, x);
    }
    return [...best.values()].sort((a, b) => score(a) - score(b)).slice(0, 3).map((x) => ({
      ...x,
      why: [
        liked.length && INTEREST_WORD[categoryOf(x.gym)],
        goodTime(x) && t("client.why.time"), nearby(x) && t("client.why.district"),
      ].filter(Boolean),
    }));
  }

  // ---------- Свободные окна недели (вкладка «Залы») ----------

  // 5 самых свободных окон: окно — 2 часа подряд (как «Лучшие часы недели» у зала), оба можно купить.
  // Берём самые свободные, но не больше одного окна на зал и на день — иначе все 5 окажутся «Вс 07:00».
  function freeWindows(days) {
    const all = [];
    for (const gym of site.gyms) {
      for (const day of days) {
        for (let i = 0; i + 1 < HOURS.length; i++) {
          const a = slot(gym, day, HOURS[i]), b = slot(gym, day, HOURS[i + 1]);
          if (a.open && b.open) all.push({ ...a, L: (a.L + b.L) / 2 });
        }
      }
    }
    all.sort((x, y) => x.L - y.L);
    const picked = [], usedGyms = new Set(), usedDays = new Set();
    for (const w of all) {
      if (picked.length === 5) break;
      if (usedGyms.has(w.gym.id) || usedDays.has(w.day)) continue;
      picked.push(w);
      usedGyms.add(w.gym.id);
      usedDays.add(w.day);
    }
    return picked;
  }

  // ---------- Тарифы ----------

  // Средняя цена днём (11–17) по залам доступных классов — из прогноза на сегодня
  function avgDayPrice(classes) {
    const prices = [];
    for (const gym of site.gyms.filter((g) => classes.includes(g.class))) {
      const preds = site.forecast.gyms[gym.id][site.today].load_pred;
      for (const h of DAY_HOURS) {
        const p = visitPrice(gym, preds[HOURS.indexOf(h)], store.gymSettings(gym));
        if (p !== null) prices.push(p);
      }
    }
    return prices.reduce((a, b) => a + b, 0) / prices.length;
  }

  return {
    site, clock, gymById, isOpenNow, dayWord, weekDays, canBook,
    slot, upcomingSlots, cheaperSoon, filteredGyms, sortKey, adviceOptions, freeWindows, avgDayPrice,
    minutesUntil: (b) => minutesUntil(site, clock, b),
  };
}
