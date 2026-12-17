// «Насколько точен AI» простыми словами. Все числа — из файлов метрик (их считает Python), руками не вписываем.
//   ai — loadAiData(): metrics (синтетика), pub (реальные открытые данные, США) — pub может быть null
//   gym — зал: на его вместимости объясняем пример «Зал на 40 человек…»
import { period, dec } from "./aiFormat.js";
import { tenOf, hundredOf } from "../../lib/forecast.js";
import { t, tr } from "../../i18n/index.js";

// Пример для зала вместимостью cap: AI говорит «половина зала», 10% вместимости — допустимая ошибка
function example(cap) {
  const pred = Math.round(cap / 2);
  const tol = cap * 0.1;
  return { cap, pred, lo: Math.floor(pred - tol) + 1, hi: Math.ceil(pred + tol) - 1 };
}

export default function Accuracy({ ai, gym }) {
  const { metrics: m, pub } = ai;
  const ex = example(gym.capacity);
  return (
    <>
      <section className="card accuracy" id="aiAccuracy">
        <div className="section-head">
          <h2>{t("ai.acc.title")}</h2>
          <span className="source-pill synthetic">{t("ai.pill.synthetic")}</span>
        </div>
        <p className="big-claim">
          {tr("ai.acc.claim", { ten: tenOf(m.share_hours_err_lt_10pp) })}
        </p>
        <p className="muted">
          {t("ai.acc.compare", {
            base: tenOf(m.share_hours_err_lt_10pp_baseline_week),
            ai: hundredOf(m.share_hours_err_lt_10pp),
            base100: hundredOf(m.share_hours_err_lt_10pp_baseline_week),
            hours: m.n_test_hours,
            period: period(m.test_period),
          })}
        </p>
        <div className="example">
          {tr("ai.acc.example", { cap: ex.cap, pred: ex.pred, lo: ex.lo, hi: ex.hi, tol: dec(ex.cap / 10) })}
        </div>
      </section>

      {pub && (
        <section className="card accuracy" id="aiReal">
          <div className="section-head">
            <h2>{t("ai.real.title")}</h2>
            <span className="source-pill real">{t("ai.pill.realUsa")}</span>
          </div>
          <p>
            {tr("ai.real.claim", {
              id: pub.openml_id,
              share: hundredOf(pub.share_hours_err_lt_10pp),
              extra: pub.extra_check ? tr("ai.real.extra", { share: hundredOf(pub.extra_check.share_hours_err_lt_10pp) }) : "",
            })}
          </p>
          <p className="muted small">
            {t("ai.real.note", { tol: Math.round(pub.max_people_year / 10), max: Math.round(pub.max_people_year) })}
          </p>
        </section>
      )}
    </>
  );
}
