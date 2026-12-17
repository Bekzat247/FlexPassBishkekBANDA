// Три карточки KPI: «Броней сегодня», «Доход сегодня», «Доход за месяц».
//   today, month — визиты для денег (moneyVisits из logic.js) за сегодня и за месяц.
import * as store from "../../lib/store.js";
import { som } from "../../lib/format.js";
import { extraText, sum } from "./logic.js";
import { t } from "../../i18n/index.js";

export default function Kpis({ site, gym, statusOf, today, month }) {
  // Брони на сегодня без отменённых
  const bookings = store.bookings().filter((b) => b.gym_id === gym.id && b.date === site.today && !store.isCancelled(b));
  const count = (s) => bookings.filter((b) => statusOf(b) === s).length;
  const bookingsSub = t("admin.kpi.bookingsSub", { arrived: count("arrived"), pending: count("pending") })
    + (count("no_show") ? t("admin.kpi.noShowSub", { n: count("no_show") }) : "");

  // «визитов: 5, из них неявки: 1»
  const visitsSub = (list) => t("admin.kpi.visits", { n: list.length }) + extraText(list);

  return (
    <>
      <div className="card kpi">
        <div className="label">{t("admin.kpi.bookingsToday")}</div>
        <div className="value" id="kpiBookings">{bookings.length}</div>
        <div className="muted small" id="kpiBookingsSub">{bookingsSub}</div>
      </div>
      <div className="card kpi">
        <div className="label">{t("admin.kpi.revenueToday")}</div>
        <div className="value lime" id="kpiToday">{som(sum(today, "share"))}</div>
        <div className="muted small" id="kpiTodaySub">{visitsSub(today)}</div>
      </div>
      <div className="card kpi">
        <div className="label">{t("admin.kpi.revenueMonth")}</div>
        <div className="value" id="kpiMonth">{som(sum(month, "share"))}</div>
        <div className="muted small" id="kpiMonthSub">{visitsSub(month)}</div>
      </div>
    </>
  );
}
