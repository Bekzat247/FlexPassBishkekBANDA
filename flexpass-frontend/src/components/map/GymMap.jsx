// Карта Leaflet: подложка OpenStreetMap и точки — при наведении название, по клику карточка (MapCard).
//   list       — точки после фильтра (mapItems: place / example / gym)
//   me         — где пользователь после «Рядом со мной» ({ lat, lon }) или null
//   mapRef     — сюда попадёт карта Leaflet, markersRef — { "kind-id": точка }:
//                через них страница двигает карту и открывает карточку («На карте», «Рядом со мной»)
// Значки: настоящее место — круг, пример — ромб (другой значок), подключённый зал — круг с обводкой.
import L from "leaflet";
import { MapContainer, TileLayer, CircleMarker, Marker, Popup, Tooltip } from "react-leaflet";
import { COLORS } from "../../lib/format.js";
import { useTheme } from "../../hooks/useTheme.js";
import { CENTER, MAX_ZOOM } from "./mapLogic.js";
import MapCard from "./MapCard.jsx";
import { t } from "../../i18n/index.js";

const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
// Подпись подложки (HTML для Leaflet): текст ссылки — map.osmContributors
const attribution = () => `© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">${t("map.osmContributors")}</a>`;
const EXAMPLE_ICON = L.divIcon({ className: "pin-wrap", html: '<span class="pin-example"></span>', iconSize: [22, 22], iconAnchor: [11, 11] });

export default function GymMap({ list, me, mapRef, markersRef, onOpenGym, onConnect }) {
  // Новая тема — компонент рисуется заново, и точки берут цвета новой темы (COLORS читает CSS-переменные)
  useTheme();
  const keep = (key) => (marker) => { markersRef.current[key] = marker; };

  return (
    // MapContainer не передаёт role и aria-label в свой div, поэтому они на обёртке
    <div role="region" aria-label={t("map.aria")}>
      <MapContainer id="map" className="map" ref={mapRef}
        center={[CENTER.lat, CENTER.lon]} zoom={12} scrollWheelZoom={false} maxZoom={MAX_ZOOM}>
        <TileLayer url={TILES} maxZoom={MAX_ZOOM} attribution={attribution()} />

        {list.map((x) => {
          const key = `${x.kind}-${x.id}`;
          const inner = (
            <>
              <Tooltip direction="top" offset={[0, -6]}>{x.kind === "example" ? t("map.exampleTooltip", { name: x.name }) : x.name}</Tooltip>
              <Popup><MapCard item={x} onOpenGym={onOpenGym} onConnect={onConnect} /></Popup>
            </>
          );
          if (x.kind === "example") {
            return <Marker key={key} ref={keep(key)} position={[x.lat, x.lon]} icon={EXAMPLE_ICON}>{inner}</Marker>;
          }
          const gym = x.kind === "gym";
          return (
            <CircleMarker key={key} ref={keep(key)} center={[x.lat, x.lon]} radius={gym ? 10 : 7}
              pathOptions={{ color: gym ? COLORS.green : COLORS.bg, weight: gym ? 3 : 2, fillColor: COLORS.accent, fillOpacity: 0.95 }}>
              {inner}
            </CircleMarker>
          );
        })}

        {me && (
          <CircleMarker center={[me.lat, me.lon]} radius={7} pathOptions={{ color: COLORS.accent, weight: 3, fillOpacity: 0 }}>
            <Tooltip>{t("map.youAreHere")}</Tooltip>
          </CircleMarker>
        )}
      </MapContainer>
    </div>
  );
}
