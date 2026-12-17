// Данные сайта и «сегодня» по времени Бишкека. Серверный режим: всё через API бэкенда (/api/site, /api/places,
// /api/model/…). Только явный демо-режим (?api=off) использует снимок public/data/ — его делает бэкенд
// командой manage.py export-static (репозиторий flexpass-backend).
import { t } from "../i18n/index.js";
import * as store from "./store.js";
import { bishkekNow } from "./clock.js";
import { api, SERVER_DOWN } from "./api.js";

export { bishkekNow };

export async function loadJSON(name) {
  // BASE_URL — base из vite.config.js («/»): путь верный и в npm run dev, и в npm run preview
  const res = await fetch(`${import.meta.env.BASE_URL}data/${name}`, { cache: "no-cache" });
  if (!res.ok) throw new Error(t("fatal.loadFile", { name, status: res.status }));
  return res.json();
}

// Какой день из forecast.json считать «сегодня». Если сегодняшней даты в файле нет —
// берём первый день и честно пишем «демо-день» (docs/SPEC.md §6).
export function pickDays(forecast, todayDate) {
  let i = forecast.days.indexOf(todayDate);
  const isDemoDay = i < 0;
  if (isDemoDay) i = 0;
  return { today: forecast.days[i], tomorrow: forecast.days[i + 1] || null, isDemoDay };
}

// Залы-примеры называются на языке сайта («Пример / Мисал / Example: …»): имя читается из словаря при показе.
// Ключ — русское имя из gyms.json / базы; у подключённых залов имя — их собственное, его не переводим.
const EXAMPLE_NAMES = { "Пример: фитнес-зал": "fitness", "Пример: студия йоги": "yoga", "Пример: премиум-клуб": "premium" };

// Залы для страниц: имя примера на языке сайта; новый зал без своей истории получает прогноз похожего
// примера (forecast_from — его id на сервере) → { id, name }
function prepareGyms(gyms) {
  const out = gyms.map((g) => {
    const copy = { ...g };
    const key = g.is_demo && EXAMPLE_NAMES[g.name];
    if (key) Object.defineProperty(copy, "name", { get: () => t(`exampleGym.${key}`), enumerable: true });
    return copy;
  });
  for (const g of out) {
    if (!g.forecast_from || typeof g.forecast_from === "object") continue;
    const id = g.forecast_from;
    g.forecast_from = { id, get name() { return out.find((x) => x.id === id)?.name || id; } };
  }
  return out;
}

// Всё, что нужно страницам «Клиент» и «Зал».
export async function loadSiteData() {
  if (store.IS_SERVER) {
    await store.start();
    const { gyms, forecast } = store.serverSite();
    return { gyms: prepareGyms(gyms), forecast, ...pickDays(forecast, bishkekNow().date) };
  }
  if (!store.IS_DEMO) throw new Error(t("fatal.backendUnavailable", { api: SERVER_DOWN || t("fatal.apiMissing") }));
  const [gymsFile, forecast] = await Promise.all([loadJSON("gyms.json"), loadJSON("forecast.json")]);
  await store.start(); // демо: проверка неявок по таймеру
  return { gyms: prepareGyms(gymsFile.gyms), forecast, ...pickDays(forecast, bishkekNow().date) };
}

// «Прогноз AI»: точность модели, проверка на прошлой неделе, оценка на месяц, проверка на реальных данных.
// Все числа — из файлов, которые считает Python-модель бэкенда (model/train.py, train_public.py, month_estimate.py):
// сервер отдаёт их по /api/model/<имя>, в демо — снимок public/data/<имя>.json.
// Необязательный файл не загрузился — его блок не показываем (null), остальное работает.
const modelFile = (name) => {
  if (store.IS_SERVER) return api(`/api/model/${name}`);
  if (store.IS_DEMO) return loadJSON(`${name}.json`);
  return Promise.reject(new Error(t("fatal.backendUnavailable", { api: SERVER_DOWN || t("fatal.apiMissing") })));
};
const optional = (name) => modelFile(name).catch((err) => {
  console.warn(`Нет файла модели ${name}:`, err.message);
  return null;
});
export async function loadAiData() {
  const [metrics, testWeek, estimate, importance, pub, pubTest] = await Promise.all([
    modelFile("metrics"), modelFile("test_week"), optional("month_estimate"),
    optional("feature_importance"), optional("metrics_public"), optional("test_public"),
  ]);
  return { metrics, testWeek, estimate, importance, pub, pubTest };
}

// Каталог настоящих мест (карта, выбор места при регистрации зала): сервер — /api/places
// (у подключённого места есть gym_id), демо — data/catalog.json. Формат один и тот же.
export async function loadPlaces() {
  if (store.IS_SERVER) return api("/api/places");
  if (!store.IS_DEMO) throw new Error(t("fatal.backendUnavailable", { api: SERVER_DOWN || t("fatal.apiMissing") }));
  const c = await loadJSON("catalog.json");
  return { ...c, places: c.places.map((p) => ({ ...p, gym_id: null })) };
}
