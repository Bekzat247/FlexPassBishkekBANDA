// «Деньги» за месяц: сколько заплатили клиенты, комиссия, сколько получил зал.
//   month — визиты для денег за месяц (moneyVisits из logic.js).
import * as store from "../../lib/store.js";
import { som } from "../../lib/format.js";
import { t } from "../../i18n/index.js";
import { COMMISSION, LATE_KEPT, sum } from "./logic.js";

export default function Money({ month }) {
  const paid = sum(month, "price");
  const share = sum(month, "share");
  const synthetic = month.filter((v) => v.is_synthetic).length;
  return (
    <section className="card" id="secMoney">
      <h2>{t("admin.money.title")}</h2>
      <div id="money">
        <>
          <div className="money-line"><span className="muted">{t("admin.money.paid")}</span><b>{som(paid)}</b></div>
          <div className="money-line"><span className="muted">{t("admin.money.commission", { p: COMMISSION })}</span><b>{som(paid - share)}</b></div>
          <div className="money-line"><span>{t("admin.money.received")}</span><b className="ok">{som(share)}</b></div>
          <p className="muted small" style={{ marginTop: 12 }}>{t("admin.money.rules", { kept: LATE_KEPT })}</p>
          {synthetic > 0 && (
            <p className="muted small" style={{ marginTop: 8 }}>
              {t("admin.money.synthetic", { n: synthetic, total: month.length })}
            </p>
          )}
        </>
      </div>
    </section>
  );
}
