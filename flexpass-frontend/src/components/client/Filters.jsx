// Фильтры-пилюли над списком залов: район, класс, категория (фитнес / йога / пилатес) и сортировка.
// filters — { district, class, category, sort }; onChange(новые фильтры).
import { CLASS_NAMES, CATEGORIES, districtName } from "../../lib/config.js";
import { t } from "../../i18n/index.js";

// Ряды пилюль: [значение, подпись]; "" — «Все»
function filterRows(gyms) {
  const districts = [...new Set(gyms.map((g) => g.district))].sort();
  const all = ["", t("client.filter.all")];
  return [
    { key: "district", label: t("client.filter.district"), options: [all, ...districts.map((d) => [d, districtName(d)])] },
    { key: "class", label: t("client.filter.class"), options: [all, ...Object.entries(CLASS_NAMES)] },
    { key: "category", label: t("client.filter.category"), options: [all, ...Object.entries(CATEGORIES)] },
    { key: "sort", label: t("client.filter.sort"), options: [["cheap", t("client.filter.cheap")], ["empty", t("client.filter.empty")]] },
  ];
}

export default function Filters({ gyms, filters, onChange }) {
  return (
    <section className="filters" id="filters" aria-label={t("client.filter.label")}>
      {filterRows(gyms).map((row) => (
        <div className="filter-row" role="group" aria-label={row.label} key={row.key}>
          <span className="filter-label">{row.label}</span>
          {row.options.map(([value, text]) => {
            const on = filters[row.key] === value;
            return (
              <button key={value} className={on ? "pill active" : "pill"} data-fkey={row.key} data-fval={value}
                aria-pressed={on} onClick={() => onChange({ ...filters, [row.key]: value })}>{text}</button>
            );
          })}
        </div>
      ))}
    </section>
  );
}
