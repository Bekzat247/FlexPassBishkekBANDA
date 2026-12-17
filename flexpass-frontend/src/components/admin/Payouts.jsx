// «Выплаты»: раз в неделю по отчёту (docs/SPEC.md §2.2 п.7) — таблица визитов недели, итоги и CSV.
// Сервер: отчёт CSV считает бэкенд, ниже — прошлые недели (выплачено) из базы.
import { useEffect, useState } from "react";
import * as store from "../../lib/store.js";
import { som, hh, shortDate } from "../../lib/format.js";
import { t } from "../../i18n/index.js";
import { COMMISSION, LATE_KEPT, STATUS, addDays, downloadCsv, payoutWeek } from "./logic.js";

// Сервер: прошлые недели из таблицы payouts (закрытые недели) + текущая
function History({ gymId, version }) {
  const [weeks, setWeeks] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    store.payoutHistory(gymId).then((w) => alive && setWeeks(w), (err) => alive && setError(err.message));
    return () => { alive = false; };
  }, [gymId, version]);
  if (error) return <p className="warn small">{error}</p>;
  if (!weeks) return <p className="muted small">{t("admin.loadingWeeks")}</p>;
  const past = weeks.filter((w) => w.status === "paid");
  if (!past.length) return <p className="muted small">{t("admin.payouts.noPast")}</p>;
  return (
    <>
      <h3 style={{ margin: "16px 0 8px" }}>{t("admin.payouts.pastTitle")}</h3>
      <div className="table-wrap">
        <table className="metrics compact">
          <thead><tr>
            <th>{t("admin.payouts.col.week")}</th><th>{t("admin.payouts.col.visits")}</th><th>{t("admin.payouts.col.paid")}</th>
            <th>{t("admin.payouts.col.fee")}</th><th>{t("admin.payouts.col.toGym")}</th><th>{t("admin.payouts.col.status")}</th>
          </tr></thead>
          <tbody>
            {past.map((w) => (
              <tr key={w.from}>
                <td>{`${shortDate(w.from)}–${shortDate(w.to)}`}{w.is_synthetic ? " *" : ""}</td>
                <td>{w.visits}</td><td>{som(w.kept)}</td><td>{som(w.fee)}</td><td>{som(w.share)}</td>
                <td><span className="badge green">{t("admin.payouts.paidOn", { date: shortDate(w.pay_date) })}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {past.some((w) => w.is_synthetic) && (
        <p className="muted small" style={{ marginTop: 8 }}>{t("admin.payouts.syntheticPast")}</p>
      )}
    </>
  );
}

export default function Payouts({ site, gym, statusOf }) {
  const [csvError, setCsvError] = useState("");

  const w = payoutWeek(gym.id, site.today, statusOf);
  const n = (key) => w.rows.filter((r) => r.key === key).length;
  const extra = [n("no_show") && t("admin.payouts.noShows", { n: n("no_show") }),
    n("late_cancel") && t("admin.extra.lateCancels", { n: n("late_cancel") })].filter(Boolean);
  const synthetic = w.rows.filter((r) => r.synthetic).length;

  async function csv() {
    setCsvError("");
    if (!store.IS_SERVER) return downloadCsv(w, gym.id);
    try {
      await store.downloadPayoutCsv(gym.id, w.from);
    } catch (err) {
      setCsvError(err.message);
    }
  }

  return (
    <section className="card" id="secPayouts">
      <div className="section-head">
        <h2>{t("admin.payouts.title")}</h2>
        <button className="btn ghost small" id="csvBtn" disabled={!w.rows.length} onClick={csv}>{t("admin.payouts.csv")}</button>
      </div>
      {csvError && <p className="warn small">{csvError}</p>}
      <p className="muted small" id="payoutPeriod">
        {t("admin.payouts.period", { from: shortDate(w.from), to: shortDate(w.to), pay: shortDate(addDays(w.to, 1)) })}
      </p>
      <p className="muted small" style={{ marginBottom: 12 }}>{t("admin.payouts.howItWorks")}</p>
      <div id="payouts">
        {w.rows.length ? (
          <>
            <div className="table-wrap">
              <table className="metrics compact">
                <thead><tr>
                  <th>{t("admin.payouts.col.code")}</th><th>{t("admin.payouts.col.date")}</th><th>{t("admin.payouts.col.hour")}</th>
                  <th>{t("admin.payouts.col.sum")}</th><th>{t("admin.payouts.col.status")}</th><th>{t("admin.payouts.col.toGym")}</th>
                </tr></thead>
                <tbody>
                  {w.rows.map((r) => (
                    <tr key={r.code}>
                      <td>{r.code}{r.synthetic ? " *" : ""}</td><td>{shortDate(r.date)}</td><td>{hh(r.hour)}</td>
                      <td>{som(r.kept)}</td><td>{t(STATUS[r.key][0])}</td><td>{som(r.share)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {n("late_cancel") > 0 && (
              <p className="muted small" style={{ marginTop: 8 }}>{t("admin.payouts.lateNote", { kept: LATE_KEPT })}</p>
            )}
            {synthetic > 0 && (
              <p className="muted small" style={{ marginTop: 8 }}>{t("admin.payouts.syntheticRows", { n: synthetic, total: w.rows.length })}</p>
            )}
          </>
        ) : (
          <p className="muted small">{t("admin.payouts.empty")}</p>
        )}
        <div className="money-line">
          <span className="muted">
            {extra.length
              ? t("admin.payouts.clientsPaidExtra", { n: w.rows.length, list: extra.join(", ") })
              : t("admin.payouts.clientsPaid", { n: w.rows.length })}
          </span>
          <b>{som(w.kept)}</b>
        </div>
        <div className="money-line"><span className="muted">{t("admin.money.commission", { p: COMMISSION })}</span><b>{som(w.fee)}</b></div>
        <div className="money-line"><span>{t("admin.payouts.toPay")}</span><b className="ok">{som(w.share)}</b></div>
        {store.IS_SERVER && <History gymId={gym.id} version={w.rows.length} />}
      </div>
    </section>
  );
}
