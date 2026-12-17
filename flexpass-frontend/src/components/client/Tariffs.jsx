// Тарифы (вкладка «Профиль»): платишь pay — на баланс приходит pay × (1 + bonus).
// Пакет покупают оплатой (onBuy → окно «Пополнить» с этим пакетом): тариф и бонус — после «оплачен».
// «Без тарифа» выбирают без оплаты.
import * as store from "../../lib/store.js";
import { TARIFFS, CLASS_NAMES } from "../../lib/config.js";
import { som } from "../../lib/format.js";
import { t, tr } from "../../i18n/index.js";

function Tariff({ plan, isCur, avg, onBuy }) {
  const credit = Math.round(plan.pay * (1 + plan.bonus));
  const visits = plan.pay ? t("client.tariffs.dayVisits", { n: Math.floor(credit / avg) }) : t("client.tariffs.payPerVisit");
  const btnText = t(plan.pay ? (isCur ? "client.tariffs.buyAgain" : "client.tariffs.buy") : isCur ? "client.tariffs.yours" : "client.pick");
  const act = () => (plan.pay ? onBuy(plan.id) : store.chooseTariff(plan.id));
  return (
    <article className={isCur ? "card tariff current" : "card tariff"}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3>{plan.name}</h3>
        {isCur && <span className="pill active tiny">{t("client.tariffs.yoursBadge")}</span>}
      </div>
      {plan.pay ? (
        <>
          <div className="t-price">{som(plan.pay)}</div>
          <div>{tr("client.tariffs.credit", { sum: som(credit) })} <span className="badge green">+{Math.round(plan.bonus * 100)}%</span></div>
        </>
      ) : (
        <>
          <div className="t-price">{t("client.tariffs.anyAmount")}</div>
          <div>{t("client.tariffs.sameCredit")}</div>
        </>
      )}
      <div className="small">{t("client.gymClasses", { list: plan.classes.map((c) => CLASS_NAMES[c]).join(", ") })}</div>
      <div className="small">{visits} <span className="muted">{t("client.tariffs.avg", { price: som(avg) })}</span></div>
      <div className="muted small">{plan.note}</div>
      <button className={isCur ? "btn ghost" : "btn"} data-tariff={plan.id} disabled={isCur && !plan.pay}
        onClick={() => store.withLogin("client", act)}>{btnText}</button>
    </article>
  );
}

export default function Tariffs({ page, onBuy }) {
  const current = store.role() === "client" ? store.tariff() : null;
  return (
    <section className="section" id="tariffsSection">
      <h2>{t("client.tariffs.title")}</h2>
      <p className="section-note">{t("client.tariffs.note")}</p>
      <div id="tariffs" className="grid">
        {TARIFFS.map((x) => <Tariff key={x.id} plan={x} isCur={x.id === current} avg={page.avgDayPrice(x.classes)} onBuy={onBuy} />)}
      </div>
    </section>
  );
}
