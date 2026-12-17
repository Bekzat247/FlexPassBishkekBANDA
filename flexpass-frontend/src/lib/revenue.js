// Деньги зала вперёд — только расчёты (без разметки), для вкладки «Доход и выплаты».
// Доход: оценка по последним 4 закрытым неделям (среднее, диапазон — от худшей до лучшей недели).
// Пустые часы: прогноз AI на 7 дней — часы, где загрузка ниже порога минимальной цены.
import { HOURS, PRICING } from "./config.js";
import { gymShare } from "./pricing.js";
import { addDays, openHours } from "./forecast.js";

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// weeks — закрытые недели [{ from, share }], от старой к новой. null — истории меньше 2 недель.
export function revenueOutlook(weeks) {
  const last = weeks.slice(-4);
  if (last.length < 2) return null;
  const shares = last.map((w) => w.share);
  const week = { avg: mean(shares), min: Math.min(...shares), max: Math.max(...shares) };
  const scale = (k) => ({ avg: week.avg * k, min: week.min * k, max: week.max * k });
  return { weeks: last, week, month: scale(30 / 7), year: scale(52) };
}

// Пустые часы на 7 дней вперёд (сегодня — только ещё не начавшиеся часы).
// Возвращает дни с диапазонами часов и сколько зал может получить, если продать по минимальной цене:
// low — по 1 клиенту в каждый пустой час, high — все места, которые зал отдаёт FlexPass в час.
export function emptyHours(site, gym, settings, clock) {
  const hours = openHours(gym, settings.closed_hours);
  const days = [];
  let count = 0;
  for (let i = 0; i < 7; i++) {
    const day = addDays(site.today, i);
    const preds = site.forecast.gyms[gym.id]?.[day]?.load_pred || site.forecast.gyms[gym.forecast_from?.id]?.[day]?.load_pred;
    if (!preds) break;
    const empty = hours.filter((h) => !(day === site.today && h <= clock.hour) && preds[HOURS.indexOf(h)] < PRICING.lowLoad);
    // Соседние часы — в один диапазон: 11, 12, 13 → «11:00–14:00»
    const ranges = [];
    for (const h of empty) {
      const r = ranges[ranges.length - 1];
      if (r && r.to === h) r.to = h + 1; else ranges.push({ from: h, to: h + 1 });
    }
    count += empty.length;
    days.push({ day, count: empty.length, ranges });
  }
  const perVisit = gymShare(settings.price_min);
  return {
    days, count, perVisit,
    low: count * perVisit,
    high: count * settings.max_our_per_hour * perVisit,
  };
}
