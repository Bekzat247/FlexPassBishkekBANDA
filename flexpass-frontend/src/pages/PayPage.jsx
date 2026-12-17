// Страница платёжного провайдера (#/pay/<id>). Сейчас это наша тестовая заглушка: банк не подключён,
// деньги не списываются, кнопки «Оплатить» / «Отмена» сообщают серверу итог — как вебхук банка.
// Полей карты нет и не будет: в настоящей версии здесь будет страница банка, карту вводят только там.
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import Layout from "../components/Layout.jsx";
import * as store from "../lib/store.js";
import { useStore } from "../hooks/useStore.js";
import { METHODS, STATUS_NAMES } from "../lib/payments.js";
import { som } from "../lib/format.js";
import { t } from "../i18n/index.js";

const TEST_TEXT = "pay.testMode";

function Line({ name, children }) {
  return <div className="pay-line"><span className="muted">{name}</span><span>{children}</span></div>;
}

export default function PayPage() {
  const { id } = useParams();
  const s = useStore();
  const signedIn = s.role() === "client";
  const [payment, setPayment] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    store.getPayment(id).then((p) => alive && setPayment(p))
      .catch((err) => alive && setError(err.status === 404 ? t("pay.notFound") : err.message));
    return () => { alive = false; };
  }, [id, signedIn]);

  async function finish(result) {
    setBusy(true);
    setError("");
    try {
      setPayment(await store.finishTestPayment(id, result));
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  let body;
  if (!signedIn) {
    body = (
      <>
        <p>{t("pay.ownerOnly")}</p>
        <button className="btn" onClick={() => store.askLogin("client", null, "login")}>{t("client.logIn")}</button>
      </>
    );
  } else if (!payment) {
    body = <p className={error ? "warn" : "muted"}>{error || t("pay.loading")}</p>;
  } else {
    const m = METHODS[payment.method];
    body = (
      <>
        <Line name={t("pay.recipient")}>FlexPass</Line>
        <Line name={t("pay.payment")}>{payment.number}</Line>
        <Line name={t("pay.method")}>{m ? `${m.name} (${m.note})` : payment.method}</Line>
        <Line name={t("pay.amount")}><b>{som(payment.amount)}</b></Line>
        {payment.bonus > 0 && <Line name={t("pay.bonus")}>+{som(payment.bonus)}</Line>}
        <Line name={t("pay.status")}><span id="payStatus">{STATUS_NAMES[payment.status] || payment.status}</span></Line>
        {payment.status === "created" && (
          <>
            <p className="muted small" style={{ marginTop: 12 }}>
              {t("pay.realBankNote")}
            </p>
            <div className="modal-actions">
              <button className="btn ghost" id="payCancel" disabled={busy} onClick={() => finish("cancel")}>{t("pay.cancel")}</button>
              <button className="btn" id="payOk" disabled={busy} onClick={() => finish("pay")}>{t("pay.payAmount", { sum: som(payment.amount) })}</button>
            </div>
          </>
        )}
        {payment.status === "paid" && <p className="ok pay-result">{t("pay.paid", { sum: som(payment.amount + payment.bonus) })}</p>}
        {payment.status === "cancelled" && <p className="pay-result">{t("pay.cancelled")}</p>}
        {error && <p className="warn small">{error}</p>}
        {payment.status !== "created" && (
          <div className="modal-actions">
            <Link className="btn ghost" to="/profile">{t("pay.toReceipts")}</Link>
            <Link className="btn" to="/">{t("pay.toGyms")}</Link>
          </div>
        )}
      </>
    );
  }

  return (
    <Layout banner={{ text: t(TEST_TEXT) }} active="client" title={t("pay.pageTitle")}>
      <main className="container pay-page">
        <div className="test-code pay-test" role="note"><b>{t(TEST_TEXT)}.</b>
          <span>{t("pay.testPage")}</span></div>
        <section className="card">
          <h2>{t("pay.title")}</h2>
          {body}
        </section>
      </main>
    </Layout>
  );
}
