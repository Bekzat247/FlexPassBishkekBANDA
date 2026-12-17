// Прогноз зала для графиков «Неделя → день → час» и «Месяц» — только расчёты, без разметки.
// Первые 7 дней — прогноз модели AI (forecast.json или база), дальше — оценка «типичная неделя»
// (public/data/month_estimate.json): она менее точная, и это видно на экране.
import { HOURS, PRICING } from "./config.js";
import { t } from "../i18n/index.js";

const DAY_MS = 24 * 3600 * 1000;
const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (day, n) => iso(new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS));
// День недели: 0 — понедельник … 6 — воскресенье (как в month_estimate.json)
export const weekdayIndex = (day) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;

// Названия дней (0 — понедельник) на языке сайта: ведут себя как массив (WEEKDAY_SHORT[i], .map), текст — при чтении
const MON_FIRST = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const dayNames = (kind) => new Proxy([], {
  get(_, k) {
    const list = MON_FIRST.map((d) => t(`day.${kind}.${d}`));
    const v = list[k];
    return typeof v === "function" ? v.bind(list) : v;
  },
});
export const WEEKDAY_FULL = dayNames("full");
export const WEEKDAY_SHORT = dayNames("short");

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// Часы, когда зал работает и продаёт (без закрытых им часов)
export function openHours(gym, closed = []) {
  return HOURS.filter((h) => h >= (gym.open_hour ?? 7) && h <= (gym.close_hour ?? 22) && !closed.includes(h));
}

// Загрузка зала по часам на день: { preds: [16 чисел по HOURS], kind: "ai" | "estimate" } или null.
//   site — данные сайта (прогноз); estimate — month_estimate.json; forecastId — чей прогноз (свой или похожего зала)
export function dayPreds(site, estimate, gym, day) {
  const fid = gym.forecast_from?.id || gym.id;
  const ai = site.forecast.gyms[gym.id]?.[day] || site.forecast.gyms[fid]?.[day];
  if (ai) return { preds: ai.load_pred, kind: "ai" };
  const week = estimate?.typical_week[fid] || estimate?.typical_week[gym.id];
  if (!week) return null;
  return { preds: week[String(weekdayIndex(day))], kind: "estimate" };
}

// Средняя загрузка дня в часы работы зала
export function dayMean(preds, hours) {
  return avg(hours.map((h) => preds[HOURS.indexOf(h)]).filter((x) => x != null));
}

// Дни от сегодня: n дней, у каждого — средняя загрузка и откуда она (прогноз AI или оценка)
export function daysAhead(site, estimate, gym, closed, n) {
  const hours = openHours(gym, closed);
  const out = [];
  for (let i = 0; i < n; i++) {
    const day = addDays(site.today, i);
    const p = dayPreds(site, estimate, gym, day);
    if (!p) break;
    out.push({ day, kind: p.kind, preds: p.preds, L: dayMean(p.preds, hours) });
  }
  return out;
}

// «Самые спокойные дни — вторник и четверг»: два дня с самой низкой загрузкой
export function calmestDays(days) {
  return [...days].sort((a, b) => a.L - b.L).slice(0, 2).sort((a, b) => a.day.localeCompare(b.day));
}

// Лучшее время дня: самый длинный отрезок часов подряд, когда «свободно» (загрузка ниже порога минимальной цены);
// при равной длине — где людей меньше. Если свободных часов нет — 2 часа подряд с самой низкой загрузкой.
//   hours — открытые часы; skip(h) — час уже прошёл (сегодня). Ответ: { from, to, L } — с from до to (не включая to).
export function bestTime(preds, hours, skip = () => false) {
  const list = hours.filter((h) => !skip(h)).map((h) => ({ h, L: preds[HOURS.indexOf(h)] })).filter((x) => x.L != null);
  if (!list.length) return null;
  const blocks = [];
  for (const x of list) {
    if (x.L >= PRICING.lowLoad) continue;
    const b = blocks[blocks.length - 1];
    if (b && b.to === x.h) { b.to = x.h + 1; b.loads.push(x.L); } else blocks.push({ from: x.h, to: x.h + 1, loads: [x.L] });
  }
  if (blocks.length) {
    const score = (b) => b.loads.length * 10 - avg(b.loads); // длиннее — лучше; при равной длине — пустее
    const b = blocks.reduce((a, c) => (score(c) > score(a) ? c : a));
    return { from: b.from, to: b.to, L: avg(b.loads) };
  }
  let best = null;
  for (const x of list) {
    const next = list.find((y) => y.h === x.h + 1);
    if (!next) continue;
    const L = (x.L + next.L) / 2;
    if (!best || L < best.L) best = { from: x.h, to: x.h + 2, L };
  }
  const min = list.reduce((a, c) => (c.L < a.L ? c : a));
  return best || { from: min.h, to: min.h + 1, L: min.L };
}

// Доля часов, где прогноз ошибся меньше чем на 10% вместимости (как в metrics.json) — для одного зала
export function shareWithin10(pred, actual) {
  const pairs = pred.map((p, i) => [p, actual[i]]).filter(([p, a]) => p != null && a != null);
  if (!pairs.length) return null;
  return { hit: pairs.filter(([p, a]) => Math.abs(p - a) < 0.1).length, total: pairs.length };
}

// «9 из 10»: доля → сколько из 10, округляем вниз (0,911 → 9, 0,853 → 8), чтобы не преувеличить точность
export const tenOf = (share) => Math.floor(share * 10 + 1e-9);
// «91 из 100»: обычное округление
export const hundredOf = (share) => Math.round(share * 100);
