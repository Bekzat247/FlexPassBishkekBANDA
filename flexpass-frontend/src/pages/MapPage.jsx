// Страница «Карта» (вкладка клиента): каталог настоящих мест Бишкека — фитнес, йога, пилатес — и залы FlexPass.
// Настоящие места — только факты из каталога (OpenStreetMap или со слов самого места): загрузки и цен у них нет,
// мы их не выдумываем. Цифры есть только у подключённых залов и у примеров (смоделированы — так и написано).
// Данные: каталог — /api/places или data/catalog.json; залы — те же данные сайта, что во вкладке «Залы».
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import "leaflet/dist/leaflet.css";
import Layout from "../components/Layout.jsx";
import FatalError from "../components/FatalError.jsx";
import { useLoad } from "../hooks/useSiteData.js";
import { useStore } from "../hooks/useStore.js";
import { loadSiteData, loadPlaces } from "../lib/data.js";
import { CENTER, TOP_N, mapItems, countByCategory, filterList, sortList } from "../components/map/mapLogic.js";
import SortPills from "../components/map/SortPills.jsx";
import GymMap from "../components/map/GymMap.jsx";
import MapList from "../components/map/MapList.jsx";
import { t, tp, tr } from "../i18n/index.js";

export default function MapPage() {
  const banner = { text: t("map.banner") };
  const title = t("map.pageTitle");
  const store = useStore();
  const navigate = useNavigate();
  const places = useLoad("places", loadPlaces);
  const site = useLoad(store.siteKey(), loadSiteData);
  const [sort, setSort] = useState("near");
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);          // показать весь список, а не первые TOP_N
  const [origin, setOrigin] = useState(CENTER);   // откуда считаем «ближе»
  const [originNote, setOriginNote] = useState("map.origin.noteCenter");   // ключ словаря подсказки под «Рядом со мной»
  const mapRef = useRef(null);     // карта Leaflet
  const markersRef = useRef({});   // "kind-id" → точка на карте

  // Геолокация: только по кнопке и с разрешения браузера, никуда не отправляется
  function locate() {
    if (!navigator.geolocation) {
      setOriginNote("map.origin.noteNoGeo");
      return;
    }
    setOriginNote("map.origin.noteAsking");
    navigator.geolocation.getCurrentPosition((pos) => {
      const me = { lat: pos.coords.latitude, lon: pos.coords.longitude, labelKey: "map.origin.fromYou" };
      setOrigin(me);
      setOriginNote("map.origin.noteYou");
      setSort("near");
      mapRef.current?.setView([me.lat, me.lon], 14);
    }, () => {
      setOriginNote("map.origin.noteDenied");
    }, { timeout: 10000 });
  }

  // «На карте»: прокрутить к карте, приблизить точку и открыть её карточку
  function showOnMap(x) {
    const map = mapRef.current;
    const marker = markersRef.current[`${x.kind}-${x.id}`];
    if (!map || !marker) return;
    map.getContainer().scrollIntoView({ behavior: "smooth", block: "center" });
    map.setView(marker.getLatLng(), 17);
    marker.openPopup();
  }
  const openGym = (id) => navigate(`/?gym=${encodeURIComponent(id)}`);
  // «Это ваш зал? Подключить» — регистрация зала с этим местом (после входа кнопки нет: аккаунт уже есть)
  const connect = store.role() ? null : (placeId) => store.askLogin("gym", null, "gym", { placeId });

  const error = places.error || site.error;
  if (error) {
    return (
      <Layout banner={banner} active="client" title={title} tabs>
        <main className="container"><FatalError error={error} /></main>
      </Layout>
    );
  }

  const ready = places.data && site.data;
  const items = ready ? mapItems(site.data.gyms, places.data.places) : [];
  const list = sortList(filterList(items, { category, query }), sort, origin);
  const shown = all ? list : list.slice(0, TOP_N);
  const me = origin === CENTER ? null : origin;
  const real = items.filter((x) => x.kind === "place").length;
  const hasGyms = items.some((x) => x.kind === "gym");

  return (
    <Layout banner={banner} active="client" title={title} tabs>
      <main className="container">
        <h1 style={{ marginTop: 16 }}>{t("map.h1")}</h1>
        <p className="card map-note">
          {tr("map.note.lead", { places: ready ? tp("map.note.places", real) : t("map.note.placesNoCount") })}
          {" "}{t("map.note.noData")}
          {" "}{tr("map.note.examples", { pin: <span className="pin-example inline" aria-hidden="true"></span> })}
        </p>

        {ready && (
          <>
            <SortPills sort={sort} onSort={setSort} counts={countByCategory(items)} category={category}
              onCategory={setCategory} query={query} onQuery={setQuery} />
            <div className="row" style={{ flexWrap: "wrap", margin: "8px 0 12px" }}>
              <button className="btn ghost small" id="locate" onClick={locate}>{t("map.locate")}</button>
              <span className="muted small" id="originNote">{t(originNote)}</span>
            </div>

            <GymMap list={list} me={me} mapRef={mapRef} markersRef={markersRef} onOpenGym={openGym} onConnect={connect} />
            <div className="legend">
              <span><i className="dot-place"></i>{t("map.legend.place")}</span>
              <span><i className="pin-example inline"></i>{t("map.legend.example")}</span>
              {hasGyms && <span><i className="dot-gym"></i>{t("map.connected")}</span>}
              <span>{t("map.legend.tap")}</span>
            </div>

            <section className="section">
              <h2 id="listTitle">{t("map.list.title", { n: list.length })}</h2>
              <p className="section-note" id="listNote">
                {sort === "near" ? t("map.list.noteNear", { origin: t(origin.labelKey) }) : t("map.list.noteName")}
              </p>
              {list.length ? <MapList list={shown} onShow={showOnMap} onOpenGym={openGym} onConnect={connect} />
                : <p className="muted">{t("map.list.empty")}</p>}
              {!all && list.length > TOP_N && (
                <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => setAll(true)}>{t("map.list.showAll")}</button>
              )}
              <p className="muted small" style={{ marginTop: 12 }}>
                {tr("map.source", {
                  link: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">{t("map.osmContributors")}</a>,
                })}
              </p>
            </section>
          </>
        )}
      </main>
    </Layout>
  );
}
