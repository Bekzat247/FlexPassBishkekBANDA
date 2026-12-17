// «Пополнить»: сумма (поле и быстрые кнопки) или пакет с бонусом, способ оплаты → «Перейти к оплате».
// Дальше — страница платёжного провайдера (#/pay/<id>; сейчас тестовая). Баланс растёт только после «оплачен».
// Номер карты, срок и CVV здесь не спрашиваем: карту вводят только на странице банка.
//   start — null (окно закрыто) или { tariff: null | "start" | "active" | "premium" } — что выбрано сразу
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Modal from "../Modal.jsx";
import * as store from "../../lib/store.js";
import { CLASS_NAMES } from "../../lib/config.js";
import { QUICK_AMOUNTS, METHODS, PACKAGES, TOP_UP_MIN, TOP_UP_MAX, bonusOf, quote } from "../../lib/payments.js";
import { som } from "../../lib/format.js";
import { t, tr } from "../../i18n/index.js";

function TopUpBody({ start, onClose }) {
  const navigate = useNavigate();
  const [amount, setAmount] = useState(start.tariff ? "" : "1000");
  const [tariff, setTariff] = useState(start.tariff || null);
  const [method, setMethod] = useState("card");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const q = quote({ amount: Number(amount), tariff, method });

  const pickAmount = (value) => { setAmount(String(value)); setTariff(null); setError(""); };
  async function go() {
    if (q.error) { setError(q.error); return; }
    setBusy(true);
    try {
      const p = await store.createPayment({ amount: q.amount, tariff: q.tariff, method });
      onClose();
      navigate(`/pay/${p.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <div className="modal-head">
        <h3>{t("pay.topUp.title")}</h3>
        <button className="close" aria-label={t("client.close")} onClick={onClose}>×</button>
      </div>

      <h4 className="form-title">{t("pay.topUp.amount")}</h4>
      <label>{t("pay.topUp.custom", { min: som(TOP_UP_MIN), max: som(TOP_UP_MAX) })}
        <input id="topUpAmount" type="number" inputMode="numeric" min={TOP_UP_MIN} max={TOP_UP_MAX} step={1}
          value={amount} placeholder={t("pay.topUp.placeholder")} onChange={(e) => pickAmount(e.target.value)} />
      </label>
      <div className="row quick-amounts">
        {QUICK_AMOUNTS.map((a) => (
          <button key={a} type="button" className={!tariff && Number(amount) === a ? "pill active" : "pill"}
            onClick={() => pickAmount(a)}>{som(a)}</button>
        ))}
      </div>

      <h4 className="form-title">{t("pay.topUp.orPackage")}</h4>
      <div className="package-list" role="radiogroup" aria-label={t("pay.topUp.packages")}>
        {PACKAGES.map((pkg) => (
          <button key={pkg.id} type="button" role="radio" aria-checked={tariff === pkg.id} data-package={pkg.id}
            className={tariff === pkg.id ? "package picked" : "package"} onClick={() => { setTariff(pkg.id); setError(""); }}>
            <b>{pkg.name}</b>
            <span>{tr("pay.topUp.packageCredit", { pay: som(pkg.pay), sum: som(pkg.pay + bonusOf(pkg)) })} <span className="badge green">+{Math.round(pkg.bonus * 100)}%</span></span>
            <span className="muted small">{t("client.gymClasses", { list: pkg.classes.map((c) => CLASS_NAMES[c]).join(", ") })}</span>
          </button>
        ))}
      </div>
      <p className="muted small">{t("pay.topUp.packageNote")}</p>

      <h4 className="form-title">{t("pay.topUp.method")}</h4>
      <div className="method-list" role="radiogroup" aria-label={t("pay.topUp.method")}>
        {Object.entries(METHODS).map(([id, m]) => (
          <label key={id} className="check method">
            <input type="radio" name="payMethod" value={id} checked={method === id} onChange={() => setMethod(id)} />
            <span><b>{m.name}</b><br /><span className="muted small">{m.note}</span></span>
          </label>
        ))}
      </div>

      <div className="pay-total" aria-live="polite">
        {q.error ? <span className="warn">{q.error}</span> : (
          <>{tr("pay.topUp.total", { amount: som(q.amount), credit: som(q.credit) })}{q.bonus > 0 && <> {t("pay.topUp.bonus", { sum: som(q.bonus) })}</>}</>
        )}
      </div>
      <p className="muted small">
        {t("pay.cardOnlyBank")} {t("pay.testNow")}
      </p>
      {error && !q.error && <p className="warn small">{error}</p>}
      <div className="modal-actions">
        <button className="btn ghost" onClick={onClose}>{t("pay.cancel")}</button>
        <button className="btn" id="goPay" disabled={busy || Boolean(q.error)} onClick={go}>{t("pay.goToPayment")}</button>
      </div>
    </>
  );
}

export default function TopUpModal({ start, onClose }) {
  return (
    <Modal open={Boolean(start)} onClose={onClose} className="modal sheet" id="topUpModal">
      {start && <TopUpBody start={start} onClose={onClose} />}
    </Modal>
  );
}
