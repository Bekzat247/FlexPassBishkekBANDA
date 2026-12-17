// «Проверка на реальных данных»: тот же метод на открытом датасете студенческого спортзала в США
// (это не Бишкек — проверяем, что метод работает на настоящем поведении людей).
//   p — metrics_public.json; test — test_public.json (последняя неделя теста, людей в зале)
import { shortDate } from "../../lib/format.js";
import { t, tr } from "../../i18n/index.js";
import Kpi from "./Kpi.jsx";
import ForecastChart from "./ForecastChart.jsx";
import { pp, people, period } from "./aiFormat.js";

// Ячейка таблицы: «5,5 чел. · 4,9 п.п.»; key — model, baseline_week или baseline_4w
const cell = (f, key) => `${people(f[`mae_${key}_people`])} · ${pp(f[`mae_${key}_pp`])}`;

// Строка таблицы: одно окно теста (4 недели)
function WindowRow({ name, f }) {
  return (
    <tr>
      <td>{name}<div className="muted small">{t("ai.pub.window", { period: period(f.test_period), hours: f.n_test_hours })}</div></td>
      <td className="ok">{cell(f, "model")}</td>
      <td>{cell(f, "baseline_week")}</td>
      <td>{cell(f, "baseline_4w")}</td>
    </tr>
  );
}

export default function PublicCheck({ p, test }) {
  const better = Math.round((1 - p.mae_model_people / p.mae_baseline_week_people) * 100);
  const link = <a href={p.url} target="_blank" rel="noopener">{p.dataset}, OpenML {p.openml_id}</a>;
  return (
    <>
      <div className="section-head">
        <h3>{t("ai.pub.title")}</h3><span className="source-pill real">{t("ai.pill.realOpen")}</span>
      </div>
      <p>{tr("ai.pub.intro")}</p>
      <div className="kpis even" style={{ margin: "16px 0" }}>
        <Kpi label={t("ai.pub.kpiModel")} value={people(p.mae_model_people)} sub={t("ai.pub.ofFull", { pp: pp(p.mae_model_pp) })} lime />
        <Kpi label={t("ai.pub.kpiWeek")} value={people(p.mae_baseline_week_people)} sub={pp(p.mae_baseline_week_pp)} />
        <Kpi label={t("ai.pub.kpi4w")} value={people(p.mae_baseline_4w_people)} sub={pp(p.mae_baseline_4w_pp)} />
        <Kpi label={t("ai.pub.kpiBetter")} value={`${better}%`} sub={t("ai.pub.kpiBetterSub")} />
      </div>
      <div className="table-wrap">
        <table className="metrics">
          <thead>
            <tr>
              <th>{t("ai.pub.colWindow")}</th><th>{t("ai.pub.colModel")}</th><th>{t("ai.pub.colWeek")}</th><th>{t("ai.pub.col4w")}</th>
            </tr>
          </thead>
          <tbody>
            <WindowRow name={t("ai.pub.rowLast")} f={p} />
            <WindowRow name={t("ai.pub.rowExtra")} f={p.extra_check} />
          </tbody>
        </table>
      </div>
      <h3 style={{ margin: "24px 0 8px" }}>{t("ai.pub.chartTitle")}</h3>
      <ForecastChart id="publicChart" timestamps={test.timestamps} pred={test.pred} actual={test.actual} baselineWeek={test.baseline_week}
        dayHour="12" y={{ min: 0, title: { display: true, text: t("ai.pub.yAxis") } }} />
      <p className="muted small" style={{ marginTop: 12 }}>
        {tr("ai.pub.footnote", {
          link,
          license: p.license,
          last: `${shortDate(p.data_last_day)}.${p.data_last_day.slice(0, 4)}`,
          train: period(p.train_period),
          val: period(p.val_period),
          test: period(p.test_period),
          max: Math.round(p.max_people_year),
        })}
      </p>
    </>
  );
}
