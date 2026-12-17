// Связь с бэкендом. Бэкенд — отдельный репозиторий flexpass-backend (FastAPI + PostgreSQL, его BACKEND.md):
// он отдаёт только API, сайт ходит к нему по адресу. Где API:
//  1. ?api=https://… в ссылке сайта — браузер запоминает (fp_api_url). ?api=off — демо-режим в этом браузере
//     (тоже запоминается), ?api=auto — забыть выбор;
//  2. иначе VITE_API_URL из .env.local (npm run dev / npm run build);
//  3. иначе http://127.0.0.1:8000 — бэкенд на этом же компьютере.
// До первого показа страницы checkServer() спрашивает /api/health (не дольше 3 секунд).
// Только ?api=off включает демо; если API недоступно в обычном режиме, данные не подменяем демо-снимком.
import { has, lang, t } from "../i18n/index.js";

const KEY = "fp_api_url";
const DEFAULT_API = "http://127.0.0.1:8000";
const TIMEOUT_MS = 3000;

const clean = (url) => (typeof url === "string" && /^https?:\/\/[^\s]+$/.test(url.trim()) ? url.trim().replace(/\/+$/, "") : "");
const LOOPBACK_HOST = /^(localhost|127(\.\d+){3}|\[::1\])$/i;
const isLoopback = (url) => { try { return LOOPBACK_HOST.test(new URL(url).hostname); } catch { return false; } };

// Адрес API — после checkServer(): "" если API не отвечает или выбрано демо
export let API_BASE = "";
export let IS_SERVER = false;
export let IS_DEMO = false;
// Адрес, который не ответил (для плашки), — "" если API не настроено, отвечает или включено демо
export let SERVER_DOWN = "";

function remembered() {
  try { return localStorage.getItem(KEY) || ""; } catch { return ""; }
}
function remember(value) {
  try {
    if (value) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
  } catch { /* не запомним — не страшно */ }
}

// Адреса по порядку: выбранный в ссылке (или запомненный) → VITE_API_URL → этот компьютер.
// "off" — демо без проверки. Сайт открыт не с этого компьютера (туннель, телефон) — адреса 127.0.0.1 / localhost
// не проверяем: там это сам телефон, а браузер мог бы спросить доступ к локальной сети.
export function candidates() {
  if (typeof location === "undefined") return { off: true, list: [] };   // тесты Vitest без браузера — демо
  const param = new URLSearchParams(location.search).get("api");
  if (param === "off") remember("off");
  else if (param === "auto") remember("");
  else if (clean(param)) remember(clean(param));
  const chosen = remembered();
  if (chosen === "off") return { off: true, list: [] };
  const fromEnv = import.meta.env.VITE_API_URL;
  if (!chosen && fromEnv === "off") return { off: true, list: [] };
  const configured = fromEnv === "off" ? "" : clean(fromEnv) || DEFAULT_API;
  const localPage = LOOPBACK_HOST.test(location.hostname);
  const list = [...new Set([clean(chosen), configured].filter((u) => u && (localPage || !isLoopback(u))))];
  return { off: false, list, chosen: clean(chosen) };
}

async function healthy(base) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/api/health`, { cache: "no-store", signal: ctrl.signal });
    return res.ok && (await res.json()).ok === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// Один раз перед первым показом страницы (src/main.jsx): какой адрес отвечает — с тем и работаем.
// Все адреса проверяем сразу, берём первый по порядку, который ответил. Запомненный адрес туннеля
// не ответил, а другой ответил — забываем его: у quick tunnel адрес новый при каждом запуске.
export async function checkServer() {
  const { off, list, chosen } = candidates();
  if (off) {
    IS_DEMO = true;
    return;
  }
  if (!list.length) return;
  const ok = await Promise.all(list.map(healthy));
  const i = ok.indexOf(true);
  if (i < 0) {
    SERVER_DOWN = list[0];
    return;
  }
  API_BASE = list[i];
  IS_SERVER = true;
  if (chosen && list[i] !== chosen) remember("");
}

// Ошибка API с текстом для человека. Бэкенд отвечает { ok: false, error: код, message: текст по-русски, …числа }.
// По-русски показываем точный текст сервера; на кыргызском и английском — текст по коду из словаря (err.<код>).
function errorText(status, data) {
  if (typeof data.text === "string") return data.text;   // текст уже на языке сайта (нет связи)
  const code = data.error;
  if (code && (lang() !== "ru" || typeof data.message !== "string") && has(`err.${code}`)) return t(`err.${code}`, data);
  if (typeof data.message === "string" && lang() === "ru") return data.message;
  return status === 422 ? t("fatal.check") : t("fatal.serverError", { status });
}
export class ApiError extends Error {
  constructor(status, data = {}) {
    const text = errorText(status, data);
    super(text);
    this.status = status;
    this.code = data.error || null;
    this.data = data;
  }
}

// Запрос к API. token — токен сессии (заголовок Authorization: Bearer …).
// body — объект (уйдёт как JSON); raw — файл (уйдёт как есть, например фото документа зала).
export async function api(path, { method = "GET", body, raw, token } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (raw !== undefined) headers["Content-Type"] = raw.type || "application/octet-stream";
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method, headers, cache: "no-store", body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    throw new ApiError(0, { text: t("fatal.noConnection", { msg: err.message }) });
  }
  const isJson = (res.headers.get("content-type") || "").includes("json");
  if (!res.ok) throw new ApiError(res.status, isJson ? await res.json() : {});
  return isJson ? res.json() : res;
}
