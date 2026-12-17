// «Профиль» → история пополнений (чеки): номер платежа, сумма, бонус, способ, время, статус.
// Платёж «ждёт оплаты» можно продолжить — ссылка на страницу оплаты.
import { Link } from "react-router-dom";
import * as store from "../../lib/store.js";
import { METHODS, STATUS_NAMES } from "../../lib/payments.js";
import { som } from "../../lib/format.js";
import { locale, t } from "../../i18n/index.js";

const when = (iso) => new Date(iso).toLocaleString(locale(), { timeZone: "Asia/Bishkek", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const STATUS_CLASS = { paid: "badge green", created: "badge yellow", cancelled: "badge grey", error: "badge grey" };

export default function Receipts() {
  if (store.role() !== "client") return null;
  const list = store.payments();
  return (
    <section className="section" id="receipts">
      <h2>{t("pay.receipts.title")}</h2>
      <p className="section-note">{t("pay.receipts.note")}</p>
      {list.length === 0 ? <p className="muted">{t("pay.receipts.empty")}</p> : (
        <div className="card receipts">
          {list.map((p) => (
            <div className="receipt" key={p.id}>
              <div>
                <b>{som(p.amount)}</b>{p.bonus > 0 && <span className="small"> {t("pay.receipts.bonus", { sum: som(p.bonus) })}</span>}
                <div className="muted small">{p.number} · {when(p.created_at)} · {METHODS[p.method]?.name || p.method}</div>
              </div>
              <div className="receipt-status">
                <span className={STATUS_CLASS[p.status] || "badge"}>{STATUS_NAMES[p.status] || p.status}</span>
                {p.status === "created" && <Link className="small" to={`/pay/${p.id}`}>{t("pay.receipts.pay")}</Link>}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
