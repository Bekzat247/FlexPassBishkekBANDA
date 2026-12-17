// «Доход от FlexPass: что дальше» и «Пустые часы следующей недели» — для владельца зала (и в примере кабинета).
// Доход: факт прошлых недель (выплаты) + оценка на следующую неделю, месяц и год с диапазоном «от–до».
// Пустые часы: прогноз AI на 7 дней и сколько на них можно заработать по минимальной цене (оценка).
// Сервер: недели — из выплат зала (/payouts/history). Демо: снимок public/data/revenue_weeks.json (manage.py export-static).
import { useEffect, useState } from "react";
import { Chart } from "react-chartjs-2";
import * as store from "../../lib/store.js";
import { loadJSON } from "../../lib/data.js";
import { applyChartTheme } from "../../lib/chartTheme.js";
import { useTheme } from "../../hooks/useTheme.js";
import { COLORS, som, shortDate, hh } from "../../lib/format.js";
import { revenueOutlook, emptyHours } from "../../lib/revenue.js";
import { weekdayIndex, WEEKDAY_SHORT } from "../../lib/forecast.js";
import { PRICING } from "../../lib/config.js";
import { t, tp } from "../../i18n/index.js";

const range = (r) => t("admin.rev.range", { min: som(r.min), max: som(r.max) });

// Закрытые недели зала, от старой к новой: [{ from, to, visits, share, is_synthetic }]
async function loadWeeks(gymId) {
  if (store.IS_SERVER) {
    const weeks = await store.payoutHistory(gymId);
    return weeks.filter((w) => w.status === "paid").reverse();
  }
  const file = await loadJSON("revenue_weeks.json");
  return file.gyms[gymId] || [];
}

function WeeksChart({ outlook }) {
  const theme = useTheme();
  applyChartTheme();
  const { weeks, week } = outlook;
  const data = {
    labels: [...weeks.map((w) => shortDate(w.from)), t("admin.rev.nextLabel")],
    datasets: [
      { label: t("admin.rev.gotSet"), data: [...weeks.map((w) => w.share), null], backgroundColor: COLORS.accent, borderRadius: 6, stack: "a" },
      { label: t("admin.rev.estimateSet"), data: [...weeks.map(() => null), Math.round(week.avg)], backgroundColor: COLORS.accent + "55",
        borderColor: COLORS.accent, borderWidth: 2, borderDash: [4, 3], borderRadius: 6, stack: "a" },
    ],
  };
  const options = {
    responsive: true, maintainAspectRatio: false, animation: false,
    plugins: { legend: { display: false }, tooltip: { callbacks: {
      label: (c) => (c.datasetIndex === 1
        ? t("admin.rev.tipEstimate", { sum: som(c.raw), range: range(week) })
        : t("admin.rev.tipGot", { sum: som(c.raw) })),
    } } },
    scales: {
      x: { grid: { display: false }, title: { display: true, text: t("admin.rev.axisWeek") } },
      y: { beginAtZero: true, title: { display: true, text: t("admin.rev.axisSom") } },
    },
  };
  return <div className="chart-box"><Chart key={theme} type="bar" data={data} options={options} /></div>;
}

function Outlook({ gym }) {
  const [weeks, setWeeks] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    loadWeeks(gym.id).then((w) => alive && setWeeks(w), (err) => alive && setError(err.message));
    return () => { alive = false; };
  }, [gym.id]);
  if (error) return <section className="card"><p className="warn small">{error}</p></section>;
  if (!weeks) return <section className="card"><p className="muted small">{t("admin.loadingWeeks")}</p></section>;
  const o = revenueOutlook(weeks);
  if (!o) {
    return (
      <section className="card" id="revenueOutlook">
        <h2>{t("admin.rev.title")}</h2>
        <p className="muted">{t("admin.rev.notYet")}</p>
      </section>
    );
  }
  const synthetic = weeks.some((w) => w.is_synthetic) || !store.IS_SERVER;
  return (
    <section className="card" id="revenueOutlook">
      <div className="section-head">
        <h2>{t("admin.rev.nextWeekTitle", { sum: som(o.week.avg) })}</h2>
        {synthetic && <span className="source-pill synthetic">{t("admin.rev.synthetic")}</span>}
      </div>
      <p className="muted small">
        {t("admin.rev.about")} {tp("admin.rev.basedOn", o.weeks.length)}
        {!store.IS_SERVER && ` ${t("admin.rev.demoNote")}`}
      </p>
      <WeeksChart outlook={o} />
      <p className="muted small">{t("admin.rev.howToRead")}</p>
      <div className="money-line"><span className="muted">{t("admin.rev.week")}</span><b>{range(o.week)}</b></div>
      <div className="money-line"><span className="muted">{t("admin.rev.month")}</span><b>{range(o.month)}</b></div>
      <div className="money-line"><span className="muted">{t("admin.rev.year")}</span><b>{range(o.year)}</b></div>
      <p className="muted small" style={{ marginTop: 8 }}>{t("admin.rev.method")}</p>
    </section>
  );
}

function EmptyHours({ site, gym, settings, clock }) {
  const e = emptyHours(site, gym, settings, clock);
  const busyDays = e.days.filter((d) => d.count);
  return (
    <section className="card" id="emptyHours">
      <div className="section-head">
        <h2>{tp("admin.empty.title", e.days.length, { count: e.count })}</h2>
        <span className="pill lime tiny">{t("admin.empty.pill")}</span>
      </div>
      <p className="muted small">
        {t("admin.empty.about", { p: Math.round(PRICING.lowLoad * 100), price: som(settings.price_min) })}
      </p>
      {busyDays.length ? (
        <ul className="empty-days">
          {busyDays.map((d) => (
            <li key={d.day}>
              <b>{d.day === site.today ? t("admin.empty.today") : `${WEEKDAY_SHORT[weekdayIndex(d.day)]} ${shortDate(d.day)}`}</b>
              <span>{d.ranges.map((r) => `${hh(r.from)}–${hh(r.to)}`).join(", ")}</span>
            </li>
          ))}
        </ul>
      ) : <p className="muted">{t("admin.empty.none")}</p>}
      {e.count > 0 && (
        <>
          <div className="money-line"><span className="muted">{t("admin.empty.low")}</span><b>{som(e.low)}</b></div>
          <div className="money-line">
            <span className="muted">{t("admin.empty.high", { n: settings.max_our_per_hour })}</span><b>{som(e.high)}</b>
          </div>
          <p className="muted small" style={{ marginTop: 8 }}>{t("admin.empty.perVisit", { sum: som(e.perVisit) })}</p>
        </>
      )}
    </section>
  );
}

export default function RevenueForecast({ site, gym, settings, clock }) {
  return (
    <div className="grid two">
      <Outlook gym={gym} />
      <EmptyHours site={site} gym={gym} settings={settings} clock={clock} />
    </div>
  );
}
