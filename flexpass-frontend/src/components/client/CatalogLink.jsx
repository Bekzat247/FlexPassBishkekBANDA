// Внизу «Залов»: ссылка на каталог настоящих мест на карте (они не подключены — бронировать их нельзя).
import { Link } from "react-router-dom";
import { useLoad } from "../../hooks/useSiteData.js";
import { loadPlaces } from "../../lib/data.js";
import { t, tp } from "../../i18n/index.js";

export default function CatalogLink() {
  const { data } = useLoad("places", loadPlaces);
  const n = data ? data.places.filter((p) => !p.gym_id).length : null;
  return (
    <Link to="/map" className="card catalog-link" id="catalogLink">
      <b>{n ? tp("client.catalog.more", n) : t("client.catalog.all")}</b>
      <span className="muted small">{t("client.catalog.note")}</span>
    </Link>
  );
}
