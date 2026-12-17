// Плашка вверху каждой страницы: откуда данные, сервер это или демо в браузере, и ошибка связи
// (сервер не ответил при открытии сайта — данные не загружаются; связь пропала потом — предупреждение).
import { useStore } from "../hooks/useStore.js";
import { shortDate } from "../lib/format.js";
import { t } from "../i18n/index.js";


// source — поле source из JSON; text — свой текст (например, на карте)
export default function DemoBanner({ source, isDemoDay = false, today = "", text }) {
  const store = useStore();
  let line = text || t(source === "real" ? "banner.real" : "banner.synthetic");
  if (store.IS_SERVER) line += t("banner.server");
  else if (store.IS_DEMO) line += t("banner.demo");
  if (isDemoDay) line += t("banner.demoDay", { date: shortDate(today) });
  const err = store.IS_SERVER && store.serverStatus().error;
  const unavailable = !store.IS_SERVER && !store.IS_DEMO;
  const warn = err ? t("banner.noServer", { msg: err }) : unavailable
    ? t("banner.serverDown", { api: store.SERVER_DOWN || t("banner.apiMissing") }) : "";
  return <div className={`demo-banner${warn ? " warn" : ""}`}>{warn ? `${line} · ${warn}` : line}</div>;
}
