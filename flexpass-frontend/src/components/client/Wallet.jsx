// Верх вкладок «Залы» и «Профиль», как в мобильном банке: приветствие, карточка баланса и круглые быстрые кнопки.
// Смотреть можно без входа; «Пополнить» и бронь — после входа клиента (store.withLogin откроет окно входа).
// «Пополнить» открывает окно оплаты (onTopUp → TopUpModal на странице).
import { Link } from "react-router-dom";
import Icon from "../Icon.jsx";
import * as store from "../../lib/store.js";
import { som } from "../../lib/format.js";
import { t, tp, tr } from "../../i18n/index.js";
import { currentTariff } from "./logic.js";

const NOTE = "client.wallet.note";
const TEST_NOTE = "client.wallet.testNote";

// «≈ N визитов днём»: баланс делим на среднюю цену 11–17 в залах тарифа
function visitsLeftText(page, tariff) {
  const n = Math.floor(store.balance() / page.avgDayPrice(tariff.classes));
  return Number.isFinite(n) ? tp("client.wallet.visitsLeft", n) : "";
}

export default function Wallet({ page, onTopUp }) {
  const u = store.user();
  const client = u?.role === "client";
  const tariff = currentTariff();
  const topUp = () => store.withLogin("client", onTopUp);
  const quickActions = (
    <nav className="quick" aria-label={t("client.wallet.quick")}>
      <button id="topUp" className="quick-btn main" onClick={topUp}><Icon name="plus" />{t("client.wallet.topUp")}</button>
      <Link className="quick-btn" to="/profile"><Icon name="layers" />{t("client.tariffs.title")}</Link>
      <Link className="quick-btn" to="/map"><Icon name="map" />{t("nav.map")}</Link>
    </nav>
  );

  if (!u) {
    return (
      <>
        <section className="welcome-hero">
          <div className="welcome-copy">
            <span className="welcome-kicker"><i />{t("client.wallet.badge")}</span>
            <h1 className="hello-title">{t("client.wallet.guestTitle")}</h1>
            <p className="guest-pitch">{t("client.wallet.guestPitch")}</p>
            <div className="welcome-actions">
              <button className="btn" onClick={() => store.askLogin(null, null, "role")}>{t("client.wallet.signUp")}</button>
              <Link className="btn ghost" to="/map">{t("client.wallet.explore")}</Link>
            </div>
            <p className="welcome-note">{t("client.wallet.browseFree")}</p>
          </div>
          <div className="welcome-brand-wrap">
            <div className="welcome-brand">
              <div className="welcome-mark" aria-hidden="true"><i /><i /><i /></div>
              <div className="welcome-wordmark">Flex<span>Pass</span></div>
              <p>{t("client.wallet.brandNote")}</p>
              <span className="welcome-glow" />
            </div>
          </div>
          <div className="welcome-stats">
            {["price", "balance", "forecast"].map((item) => (
              <div className="welcome-stat" key={item}>
                <b>{t(`client.wallet.stat.${item}`)}</b><span>{t(`client.wallet.stat.${item}Note`)}</span>
              </div>
            ))}
          </div>
        </section>
        {quickActions}
        <p className="section-note welcome-footnote" id="helloNote">{`${t(NOTE)} ${t(TEST_NOTE)}`}</p>
      </>
    );
  }

  return (
    <>
      <h1 className="hello-title">{client ? t("client.wallet.helloName", { name: u.first_name }) : t("client.wallet.hello")}</h1>
      <section className="home-top">
        <div className="card wallet">
          {u && <div className="muted small" id="balanceLabel">{t("client.wallet.balance")}</div>}
          {client ? (
            <>
              <div className="balance" id="balance">{som(store.balance())}</div>
              <div className="wallet-meta">
                <span className="pill lime" id="tariffName">{t("client.wallet.tariff", { name: tariff.name })}</span>
                <span className="small" id="visitsLeft">{visitsLeftText(page, tariff)}</span>
              </div>
            </>
          ) : u?.role === "gym" ? (
            <p className="small" style={{ marginTop: 8 }}>{tr("client.wallet.gymOwner", {}, { link: (kids) => <Link to="/gym">{kids}</Link> })}</p>
          ) : null}
        </div>
        {quickActions}
      </section>
      <p className="section-note" style={{ marginTop: 8 }} id="helloNote">{`${t(NOTE)} ${t(TEST_NOTE)}`}</p>
    </>
  );
}
