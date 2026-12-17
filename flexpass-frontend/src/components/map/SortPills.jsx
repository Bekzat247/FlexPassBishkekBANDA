// Над списком: «Сначала» (ближе / по названию), категория (фитнес / йога / пилатес) и поиск по названию или адресу.
// counts — сколько точек в каждой категории (пилатеса пока может не быть — тогда «0»).
import { SORTS } from "./mapLogic.js";
import { CATEGORIES } from "../../lib/config.js";
import { t } from "../../i18n/index.js";

export default function SortPills({ sort, onSort, counts, category, onCategory, query, onQuery }) {
  const pill = (active, text, onClick, key) => (
    <button key={key ?? text} className={active ? "pill active" : "pill"} aria-pressed={active} onClick={onClick}>{text}</button>
  );
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <div className="filters" id="mapSort">
      <div className="filter-row" role="group" aria-label={t("map.filter.kind")}>
        <span className="filter-label">{t("map.filter.kind")}</span>
        {pill(!category, t("map.filter.all", { n: total }), () => onCategory(""), "all")}
        {Object.entries(CATEGORIES).map(([c, text]) =>
          pill(category === c, `${text} · ${counts[c] || 0}`, () => onCategory(category === c ? "" : c), c))}
      </div>
      <div className="filter-row" role="group" aria-label={t("map.filter.sort")}>
        <span className="filter-label">{t("map.filter.sort")}</span>
        {SORTS.map(([value, key]) => pill(sort === value, t(key), () => onSort(value), value))}
      </div>
      <input type="search" className="map-search" placeholder={t("map.search.placeholder")} aria-label={t("map.search.aria")}
        value={query} onChange={(e) => onQuery(e.target.value)} />
    </div>
  );
}
