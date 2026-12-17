// Форматы и цвета для всех экранов. Слова — на языке сайта (src/i18n), числа — через Intl (num).
import { LOAD_LEVELS } from "./config.js";
import { labels, num, t } from "../i18n/index.js";

export const som = (n) => t("unit.som", { n: num(Math.round(n)) });
export const pct = (L) => `${Math.round(L * 100)}%`;
export const hh = (h) => `${String(h).padStart(2, "0")}:00`;
// Часы работы зала для экрана: «07:00–23:00» (close_hour — начало последнего часа, поэтому +1). Одна функция на весь сайт.
export const workHours = (gym) => `${hh(gym.open_hour ?? 7)}–${hh((gym.close_hour ?? 22) + 1)}`;
export const shortDate = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];   // как Date.getDay(): 0 — воскресенье
export const weekday = (iso) => t(`day.short.${DAY_KEYS[new Date(`${iso}T12:00:00`).getDay()]}`);

// Уровень загрузки: green < 40%, yellow 40–75%, red > 75%. Цвет всегда дублируем текстом.
export function loadLevel(L) {
  if (L < LOAD_LEVELS.green) return "green";
  if (L <= LOAD_LEVELS.red) return "yellow";
  return "red";
}
export const LEVEL_WORD = labels("level", ["green", "yellow", "red"]);
export const loadText = (L) => `${pct(L)} · ${LEVEL_WORD[loadLevel(L)]}`;

// Цвета для графиков Chart.js и карты: они рисуют на canvas, куда CSS не доходит.
// Берём их из CSS-переменных в момент рисования — так цвета всегда той темы, что включена сейчас.
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const COLORS = {
  get accent() { return cssVar("--chart-accent"); },
  get text() { return cssVar("--text"); },
  get muted() { return cssVar("--muted"); },
  get border() { return cssVar("--border"); },
  get surface2() { return cssVar("--surface-2"); },
  get bg() { return cssVar("--bg"); },
  get green() { return cssVar("--load-low"); },
  get yellow() { return cssVar("--load-mid"); },
  get red() { return cssVar("--load-high"); },
};
