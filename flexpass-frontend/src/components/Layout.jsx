// Общая рамка страниц: плашка «демо / сервер», шапка (логотип, Клиент · Зал, тема, «Войти» или имя),
// окно входа и регистрации и, для страниц клиента, нижнее меню из 4 вкладок.
//   banner — свойства для <DemoBanner> ({ source, isDemoDay, today } или { text })
//   active — какой пункт шапки подсвечен: "client" | "gym"
//   tabs   — показать нижнее меню клиента
//   title  — заголовок вкладки браузера (по умолчанию — t("site.title"))
import { useEffect } from "react";
import { Link } from "react-router-dom";
import * as store from "../lib/store.js";
import DemoBanner from "./DemoBanner.jsx";
import ThemePicker from "./ThemePicker.jsx";
import LangPicker from "./LangPicker.jsx";
import { t } from "../i18n/index.js";
import BottomNav from "./BottomNav.jsx";
import AccountButton from "./auth/AccountButton.jsx";
import AuthModal from "./auth/AuthModal.jsx";

async function resetDemo() {
  if (!window.confirm(t("nav.resetDemoConfirm"))) return;
  await store.resetDemo();
  window.location.reload();
}

function retryServer() {
  const url = new URL(window.location.href);
  if (store.IS_DEMO) url.searchParams.set("api", "auto");
  window.location.assign(url.href);
}

export default function Layout({ banner = {}, active, tabs = false, title, children }) {
  const pageTitle = title || t("site.title");
  useEffect(() => { document.title = pageTitle; }, [pageTitle]);

  // Отступ снизу под нижнее меню (CSS body.has-tabs)
  useEffect(() => {
    document.body.classList.toggle("has-tabs", tabs);
    return () => document.body.classList.remove("has-tabs");
  }, [tabs]);

  useEffect(() => {
    if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const nodes = [...document.querySelectorAll("main .welcome-hero, main .section, main article.card, main .advice")];
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.dataset.reveal = "visible";
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: "0px 0px -24px 0px" });
    nodes.forEach((node, index) => {
      if (node.dataset.reveal === "visible") return;
      node.classList.add("reveal");
      node.dataset.reveal = "pending";
      node.style.setProperty("--reveal-delay", `${(index % 4) * 55}ms`);
      observer.observe(node);
    });
    return () => observer.disconnect();
  });

  const link = (to, name, text) => <Link to={to} className={active === name ? "active" : undefined}>{text}</Link>;
  const role = store.role(); // после входа в шапке только свой раздел
  const home = role === "gym" ? "/gym" : "/";
  return (
    <>
      <DemoBanner {...banner} />
      <header className="topbar">
        <Link className="logo" to={home}>Flex<span>Pass</span></Link>
        <nav aria-label={t("nav.sections")}>
          {role !== "gym" && link("/", "client", t("nav.client"))}
          {role !== "client" && link("/gym", "gym", t("nav.gym"))}
        </nav>
        <ThemePicker />
        <LangPicker />
        <AccountButton />
        {/* На сервере данные общие (PostgreSQL) — сбрасывать из браузера нечего */}
        {!store.IS_SERVER && <>
          <button className="link-btn retry-server-btn" onClick={retryServer} aria-label={t("nav.retryServer")} title={t("nav.retryServer")}>
            <span className="retry-server-label">{t("nav.retryServer")}</span>
            <span className="retry-server-icon" aria-hidden="true">↻</span>
          </button>
          <button className="link-btn reset-demo-btn" onClick={resetDemo}>{t("nav.resetDemo")}</button>
        </>}
      </header>
      {tabs && <BottomNav />}
      {children}
      <AuthModal />
    </>
  );
}
