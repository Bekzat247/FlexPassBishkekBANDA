// Шапка: «Войти» — или, после входа, имя и меню (профиль, выйти).
import { Link, useNavigate } from "react-router-dom";
import { useStore } from "../../hooks/useStore.js";
import { t } from "../../i18n/index.js";

export default function AccountButton() {
  const store = useStore();
  const navigate = useNavigate();
  const u = store.user();
  if (!u) {
    return <button className="btn small login-btn" onClick={() => store.askLogin(null, null, "login")}>{t("auth.login.submit")}</button>;
  }
  async function out(e) {
    e.currentTarget.closest("details").open = false;
    await store.signOut();
    navigate("/");
  }
  const close = (e) => { e.currentTarget.closest("details").open = false; };
  return (
    <details className="account-menu">
      <summary aria-label={t("account.menu")}>{u.first_name || u.name}{u.is_demo ? ` · ${t("account.demo")}` : ""}</summary>
      <div className="account-pop">
        <div className="muted small">{u.role === "gym" ? t("account.gymOwner") : t("nav.client")}</div>
        <Link to={u.role === "gym" ? "/gym" : "/profile"} onClick={close}>{t("nav.profile")}</Link>
        <button className="link-btn" onClick={out}>{t("account.logout")}</button>
      </div>
    </details>
  );
}
