// Форматы и подписи только для страницы «AI» (раньше были в js/ai.js). Тексты — в словаре (ai.*), числа — по языку сайта.
import { shortDate } from "../../lib/format.js";
import { t, has, lang, locale } from "../../i18n/index.js";

// Признак модели на языке сайта (ai.feature.*). Короткие, чтобы помещались на телефоне;
// «в тот же час» — в подписи под графиком. Незнакомый признак — как есть.
export const featureName = (f) => (has(`ai.feature.${f}`) ? t(`ai.feature.${f}`) : f);

// Десятичный знак языка: «,» (ru, ky) или «.» (en). Округляем по-прежнему toFixed — цифры те же, что раньше
const point = () => (0.5).toLocaleString(locale()).replace(/\d/g, "");
// 5.53 → «5,5» (людей); в английском — «5.5»
export const num = (v) => Number(v).toFixed(1).replace(".", point());
// 4.5 → «4,5», 4 → «4» (десятая часть вместимости)
export const dec = (v) => String(v).replace(".", point());
// 6 → «6,0 п.п.» (процентные пункты загрузки)
export const pp = (v) => t("ai.unit.pp", { n: num(v) });
// 5.53 → «5,5 чел.»
export const people = (v) => t("ai.unit.people", { n: num(v) });
// ["2026-12-01", "2026-12-14"] → «01.12–14.12.2026»
export const period = (p) => `${shortDate(p[0])}–${shortDate(p[1])}.${p[1].slice(0, 4)}`;
// 10666 → «10 666»
export const thousands = (n) => Math.round(n).toLocaleString(locale());
// 4 337 000 → «4,3 млн сом»
export const millions = (n) => t("ai.unit.millions", { n: num(n / 1e6) });
// 0.209 → «+21%», −0.087 → «−9%»
export const percentChange = (v) => `${v < 0 ? "−" : "+"}${Math.abs(Math.round(v * 100))}%`;

// Пояснение про погоду из metrics.json (его пишет Python, по-русски): по-русски — как есть;
// на других языках — тот же текст из словаря с числами из файла. Не разобрали — не показываем.
// «… ниже −5 °C → 17–21 ч загрузка ×1.08; осадки > 0.5 мм → ×0.95.»
const NUM = "(\\d+(?:[.,]\\d+)?)";
const WEATHER = new RegExp(`([−-]?\\d+(?:[.,]\\d+)?)\\s*°C\\D*?(\\d+)–(\\d+)\\D*?×${NUM}\\D*?>\\s*${NUM}\\D*?×${NUM}`);
export function weatherNote(note) {
  if (!note) return "";
  if (lang() === "ru") return note;
  const m = WEATHER.exec(note);
  return m ? t("ai.weatherNote", { temp: m[1], from: m[2], to: m[3], k1: m[4], rain: m[5], k2: m[6] }) : "";
}
