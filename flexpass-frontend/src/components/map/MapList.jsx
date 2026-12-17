// Список под картой. list — уже отфильтрованные и отсортированные точки, onShow(item) — «На карте».
// Остальное — как у карточки во всплывающем окне (MapCard).
import { CATEGORIES, districtName } from "../../lib/config.js";
import { t } from "../../i18n/index.js";
import { MapLinks, EXAMPLE_NOTE } from "./MapCard.jsx";

export default function MapList({ list, onShow, onOpenGym, onConnect }) {
  return (
    <div id="mapList" className="stack">
      {list.map((x) => (
        <div key={`${x.kind}-${x.id}`} className="card map-row" data-kind={x.kind}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b>{x.name}</b>
            {x.kind === "example" && <div><span className="badge sample">{t(EXAMPLE_NOTE)}</span></div>}
            {x.kind === "gym" && <div><span className="badge green">{t("map.connected")}</span></div>}
            <div className="muted small">{CATEGORIES[x.category]}{x.address ? ` · ${x.address}` : x.district ? ` · ${districtName(x.district)}` : ""}</div>
            {x.kind === "place" && (
              <>
                <MapLinks item={x} />
                <div className="muted small">
                  {t("map.list.noData")}
                  {onConnect && <> <button className="link-btn" onClick={() => onConnect(x.id)}>{t("map.connect")}</button></>}
                </div>
              </>
            )}
          </div>
          <div className="map-row-actions">
            {x.kind !== "place" && <button className="btn small" onClick={() => onOpenGym(x.id)}>{t("map.list.open")}</button>}
            <button className="btn ghost small" onClick={() => onShow(x)}>{t("map.list.showOnMap")}</button>
          </div>
        </div>
      ))}
    </div>
  );
}
