// Языки сайта: русский (основной), кыргызский, английский. Свой маленький i18n без библиотек.
//   t("pay.title")                 → текст на текущем языке; {name} в тексте — из vars: t("x", { name })
//   tp("client.visits", 5)         → «5 визитов» / «5 visits»: формы one / few / many / other (Intl.PluralRules)
//   tr("x", { sum: <b>…</b> })     → текст с разметкой <b>…</b> и элементами React вместо {sum}
//   useT()                         → { t, tp, tr, lang } в компоненте; при смене языка страница рисуется заново
// Тексты: ru.json, ky.json, en.json — одинаковые ключи (проверяет i18n.test.js). Язык: ?lang=ky в ссылке (для поиска
// и чтобы поделиться), иначе выбор в localStorage fp_lang, иначе язык браузера (ky → KY, en → EN, иначе RU). t() зовём только при рисовании, не при импорте модуля.
import { createElement, Fragment, useEffect, useState } from "react";
import ru from "./ru.json";
import ky from "./ky.json";
import en from "./en.json";

export const LANGS = ["ru", "ky", "en"];
export const LANG_NAMES = { ru: "RU", ky: "KY", en: "EN" };
const DICTS = { ru, ky, en };
const KEY = "fp_lang";

function detect() {
  if (typeof document === "undefined") return "ru";   // тесты Vitest без браузера — русский
  const param = new URLSearchParams(location.search).get("lang");
  try {
    if (LANGS.includes(param)) localStorage.setItem(KEY, param);
  } catch { /* не запомним — не страшно */ }
  if (LANGS.includes(param)) return param;
  try {
    const saved = localStorage.getItem(KEY);
    if (LANGS.includes(saved)) return saved;
  } catch { /* localStorage недоступен — берём язык браузера */ }
  const nav = ((navigator.languages && navigator.languages[0]) || navigator.language || "").toLowerCase();
  if (nav.startsWith("ky")) return "ky";
  if (nav.startsWith("en")) return "en";
  return "ru";
}

let current = detect();
const listeners = new Set();
// <html lang>, описание и канонический адрес — на языке сайта (заголовок вкладки ставит Layout).
// У каждого языка свой адрес: …/, …/?lang=ky, …/?lang=en (если в странице есть <link rel="canonical">, он тоже меняется).
function applyHtml() {
  if (typeof document === "undefined") return;
  document.documentElement.lang = current;
  document.querySelector('meta[name="description"]')?.setAttribute("content", t("site.description"));
  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) {
    const url = new URL(canonical.href);
    url.search = current === "ru" ? "" : `?lang=${current}`;
    canonical.href = url.href;
  }
}

export const lang = () => current;
export function setLang(next) {
  if (!LANGS.includes(next) || next === current) return;
  current = next;
  try { localStorage.setItem(KEY, next); } catch { /* не запомним — не страшно */ }
  // В ссылке был ?lang= — меняем и его, иначе после обновления страницы вернётся старый язык
  const url = typeof location === "undefined" ? null : new URL(location.href);
  if (url?.searchParams.has("lang")) {
    url.searchParams.set("lang", next);
    history.replaceState(history.state, "", url.href);
  }
  applyHtml();
  listeners.forEach((cb) => cb());
}
export function onLang(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

// Числа и даты (Intl): ky-KG, если браузер его знает, иначе как ru-RU
const KY_OK = (() => {
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(["ky-KG"]).length > 0 && Intl.NumberFormat.supportedLocalesOf(["ky-KG"]).length > 0;
  } catch {
    return false;
  }
})();
export function locale() {
  if (current === "en") return "en-GB";
  if (current === "ky" && KY_OK) return "ky-KG";
  return "ru-RU";
}
export const num = (n) => Number(n).toLocaleString(locale());

function lookup(dict, key) {
  return key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), dict);
}
const fill = (text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m)) : text);

export function has(key) {
  return lookup(DICTS[current], key) !== undefined || lookup(ru, key) !== undefined;
}

export function t(key, vars) {
  let s = lookup(DICTS[current], key);
  if (typeof s !== "string") s = lookup(ru, key);   // нет перевода — по-русски (i18n.test.js не даст этому случиться)
  return typeof s === "string" ? fill(s, vars) : key;
}

// Формы слова по числу: { "one": "{n} визит", "few": "{n} визита", "many": "{n} визитов", "other": "{n} визита" }
const PLURAL = {};
function pluralRule(n) {
  try {
    PLURAL[current] ||= new Intl.PluralRules(current === "ky" ? "ky" : current);
    return PLURAL[current].select(n);
  } catch {
    return "other";
  }
}
export function tp(key, n, vars = {}) {
  let forms = lookup(DICTS[current], key);
  if (!forms || typeof forms !== "object") forms = lookup(ru, key);
  if (!forms || typeof forms !== "object") return key;
  return fill(forms[pluralRule(n)] ?? forms.other, { n: num(n), ...vars });
}

// Текст с разметкой: «Вернётся <b>{sum}</b> из {price}». Теги — <b> и свои: tags = { link: (kids) => <Link>…</Link> }.
// Переменные могут быть строками или элементами React.
export function tr(key, vars = {}, tags = {}) {
  const all = { b: (kids) => createElement("b", null, ...kids), ...tags };
  const subst = (s) => s.split(/(\{\w+\})/).filter(Boolean)
    .map((part) => { const m = /^\{(\w+)\}$/.exec(part); return m && m[1] in vars ? vars[m[1]] : part; });
  const raw = t(key);
  const out = [];
  const re = /<(\w+)>(.*?)<\/\1>/g;
  let last = 0;
  let m;
  while ((m = re.exec(raw))) {
    out.push(...subst(raw.slice(last, m.index)));
    const tag = all[m[1]];
    out.push(tag ? tag(subst(m[2])) : m[2]);
    last = re.lastIndex;
  }
  out.push(...subst(raw.slice(last)));
  return createElement(Fragment, null, ...out);
}

// Подписи по id, которые переводятся в момент чтения: labels("class", ["standard"]).standard → t("class.standard").
// Object.entries / Object.keys тоже работают.
export function labels(prefix, ids) {
  const o = {};
  ids.forEach((id) => Object.defineProperty(o, id, { enumerable: true, get: () => t(`${prefix}.${id}`) }));
  return o;
}

applyHtml();

// Хук: компонент перерисуется при смене языка
export function useLang() {
  const [, setV] = useState(0);
  useEffect(() => onLang(() => setV((v) => v + 1)), []);
  return current;
}
export function useT() {
  const l = useLang();
  return { t, tp, tr, lang: l };
}
