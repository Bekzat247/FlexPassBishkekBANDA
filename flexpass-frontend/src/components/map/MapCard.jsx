// Карточка точки карты — во всплывающем окне и в списке под картой.
//   item      — точка из mapItems(): place (настоящее место), example (пример) или gym (подключённый зал)
//   onOpenGym(id)       — открыть зал во вкладке «Залы» (загрузка, цены, бронь)
//   onConnect(placeId)  — «Это ваш зал? Подключить» → регистрация зала с этим местом (null — кнопку не показываем)
// У настоящего места только факты из каталога: ни загрузки, ни цен мы не знаем и не выдумываем.
import { CATEGORIES, districtName } from "../../lib/config.js";
import { t, tr } from "../../i18n/index.js";
import { googleMapsUrl, osmUrl, linkOf, instagramOf, phonesOf } from "./mapLogic.js";

// Ключ словаря пометки примера («Пример — не настоящий зал, цифры смоделированы»): на экран — t(EXAMPLE_NOTE)
export const EXAMPLE_NOTE = "map.exampleNote";

export function MapLinks({ item }) {
  const site = linkOf(item.website);
  const insta = instagramOf(item.instagram);
  return (
    <div className="small map-links">
      {phonesOf(item.phone).map((p) => <a key={p} href={`tel:${p.replace(/[^\d+]/g, "")}`}>{p}</a>)}
      {site && <a href={site.url} target="_blank" rel="noopener noreferrer">{site.label}</a>}
      {insta && <a href={insta.url} target="_blank" rel="noopener noreferrer">{insta.label}</a>}
      <a href={osmUrl(item)} target="_blank" rel="noopener noreferrer">OpenStreetMap</a>
      <a href={googleMapsUrl(item)} target="_blank" rel="noopener noreferrer">{t("map.googleMaps")}</a>
    </div>
  );
}

// Подпись источника: OSM или само место (ручное добавление командой)
export function PlaceSource({ item }) {
  if (item.source === "manual" && item.source_url) {
    const link = <a href={item.source_url} target="_blank" rel="noopener noreferrer">{linkOf(item.source_url).label}</a>;
    return <div className="muted tiny-text">{tr("map.sourceManual", { link })}</div>;
  }
  return <div className="muted tiny-text">© {t("map.osmContributors")}</div>;
}

export function PlaceBody({ item, onConnect }) {
  return (
    <>
      <div className="muted small">{CATEGORIES[item.category]}{item.address ? ` · ${item.address}` : ""}</div>
      {item.opening_hours && <div className="small">{tr("map.openingHours", { hours: <code>{item.opening_hours}</code> })}</div>}
      <MapLinks item={item} />
      <div className="small no-data">{t("map.noData")}</div>
      {onConnect && (
        <button className="btn ghost small" onClick={() => onConnect(item.id)}>{t("map.connect")}</button>
      )}
      <PlaceSource item={item} />
    </>
  );
}

export function GymBody({ item, onOpenGym }) {
  return (
    <>
      {item.kind === "example"
        ? <span className="badge sample">{t(EXAMPLE_NOTE)}</span>
        : <span className="badge green">{t("map.connected")}</span>}
      <div className="muted small">{CATEGORIES[item.category]} · {item.address || districtName(item.district)}</div>
      <button className="btn small" onClick={() => onOpenGym(item.id)}>{t("map.openGym")}</button>
    </>
  );
}

export default function MapCard({ item, onOpenGym, onConnect }) {
  return (
    <div className="map-card">
      <b>{item.name}</b>
      {item.kind === "place" ? <PlaceBody item={item} onConnect={onConnect} /> : <GymBody item={item} onOpenGym={onOpenGym} />}
    </div>
  );
}
