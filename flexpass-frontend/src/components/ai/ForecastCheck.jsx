// «Проверка: прогноз и факт»: неделя, которую модель не видела при обучении (test_week.json),
// — линия прогноза AI и линия того, что было на самом деле, в людях. Человек сам видит, что AI угадывает.
//   ai — loadAiData(); gym — зал (у нового зала без истории — неделя похожего зала-примера)
import ForecastChart from "./ForecastChart.jsx";
import { shareWithin10 } from "../../lib/forecast.js";
import { shortDate } from "../../lib/format.js";
import { dec } from "./aiFormat.js";
import { t } from "../../i18n/index.js";

export default function ForecastCheck({ ai, gym }) {
  const id = ai.testWeek[gym.id] ? gym.id : gym.forecast_from?.id;
  const week = id && ai.testWeek[id];
  if (!week) return null;
  const s = shareWithin10(week.pred, week.actual);
  const people = (a) => a.map((v) => (v == null ? null : Math.round(v * gym.capacity)));
  const first = week.timestamps[0], last = week.timestamps[week.timestamps.length - 1];
  return (
    <section className="card" id="aiCheck">
      <div className="section-head">
        <h2>{t("ai.check.title", { hit: s.hit, total: s.total })}</h2>
        <span className="source-pill synthetic">{t("ai.pill.synthetic")}</span>
      </div>
      <p className="muted small">
        {t("ai.check.note", { from: shortDate(first), to: shortDate(last), tol: dec(gym.capacity / 10) })}
        {id !== gym.id && <> {t("ai.check.otherGym", { name: gym.forecast_from.name })}</>}
      </p>
      <ForecastChart id="checkChart" timestamps={week.timestamps} pred={people(week.pred)} actual={people(week.actual)}
        dayHour="07" y={{ min: 0, title: { display: true, text: t("ai.check.yAxis") } }} />
      <p className="muted small" style={{ marginTop: 8 }}>
        {t("ai.check.howTo")}
      </p>
    </section>
  );
}
