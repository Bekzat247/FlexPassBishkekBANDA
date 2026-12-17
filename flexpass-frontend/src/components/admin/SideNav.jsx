// Слева: зал и 4 вкладки кабинета. На ноутбуке — узкое меню слева, на телефоне — вкладки сверху.
//   own — кабинет владельца (только его зал); иначе — выбор зала-примера. onSelect(id) — выбрали другой зал.
//   tab — открытая вкладка ("" — «Брони и вход»). Вкладка — часть адреса: #/gym/g1/ai.
import { Link } from "react-router-dom";
import { districtName } from "../../lib/config.js";
import { t } from "../../i18n/index.js";

// [вкладка в адресе, ключ подписи]
export const GYM_TABS = [
  ["", "admin.tab.main"], ["ai", "admin.tab.ai"], ["money", "admin.tab.money"], ["settings", "admin.tab.settings"],
];

export default function SideNav({ gyms, gymId, own, tab, onSelect }) {
  const options = gyms.map((g) => <option key={g.id} value={g.id}>{`${g.name} · ${districtName(g.district)}`}</option>);
  return (
    <aside className="side">
      {own
        ? <div><div className="muted small">{t("admin.nav.yourGym")}</div><b>{gyms[0].name}</b></div>
        : <label>{t("admin.nav.example")} <select id="gymSelect" value={gymId} onChange={(e) => onSelect(e.target.value)}>{options}</select></label>}
      <nav className="side-nav" aria-label={t("admin.nav.aria")}>
        {GYM_TABS.map(([id, key]) => (
          <Link key={id || "main"} to={`/gym/${gymId}${id ? `/${id}` : ""}`} replace
            className={`pill${tab === id ? " active" : ""}`} aria-current={tab === id ? "page" : undefined} data-tab={id || "main"}>
            {t(key)}
          </Link>
        ))}
      </nav>
    </aside>
  );
}
