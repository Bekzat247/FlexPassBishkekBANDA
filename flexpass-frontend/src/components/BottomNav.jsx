// Меню приложения клиента из 4 вкладок: на телефоне внизу экрана, на ноутбуке сверху (CSS .app-tabs).
import { NavLink } from "react-router-dom";
import Icon from "./Icon.jsx";
import { t } from "../i18n/index.js";

const TABS = [
  { to: "/", icon: "grid", text: "nav.gyms" },
  { to: "/map", icon: "map", text: "nav.map" },
  { to: "/visits", icon: "ticket", text: "nav.visits" },
  { to: "/profile", icon: "user", text: "nav.profile" },
];

export default function BottomNav() {
  return (
    <nav className="app-tabs" aria-label={t("nav.clientMenu")}>
      {TABS.map((tab) => (
        // NavLink сам ставит class="active" и aria-current="page" на текущей вкладке
        <NavLink key={tab.to} to={tab.to} end><Icon name={tab.icon} />{t(tab.text)}</NavLink>
      ))}
    </nav>
  );
}
