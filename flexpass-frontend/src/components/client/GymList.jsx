// Список залов под фильтры: сначала дешевле сейчас или меньше людей.
import GymCard from "./GymCard.jsx";
import { t } from "../../i18n/index.js";

export default function GymList({ page, filters, onOpen }) {
  const list = page.filteredGyms(filters)
    .map((g) => ({ g, key: page.sortKey(g, filters.sort) }))
    .sort((a, b) => (a.key === b.key ? 0 : a.key - b.key)); // Infinity − Infinity = NaN, поэтому сравниваем сначала
  return (
    <section id="gymList" className="grid" style={{ marginTop: 16 }}>
      {list.length
        ? list.map((x) => <GymCard key={x.g.id} page={page} gym={x.g} onOpen={onOpen} />)
        : <p className="muted">{t("client.noGyms")}</p>}
    </section>
  );
}
