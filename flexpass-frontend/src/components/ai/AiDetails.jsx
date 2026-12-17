// «Подробнее о модели» (свёрнуто): средняя ошибка в людях, откуда данные, на что смотрит модель,
// как прогноз превращается в цену, проверка на реальных данных и ограничения. Технические слова (MAE, п.п.) — только здесь.
//   ai — loadAiData()
import FeatureImportance from "./FeatureImportance.jsx";
import HowItWorks from "./HowItWorks.jsx";
import PublicCheck from "./PublicCheck.jsx";
import Limits from "./Limits.jsx";
import { num, pp, period, weatherNote } from "./aiFormat.js";
import { t } from "../../i18n/index.js";

export default function AiDetails({ ai }) {
  const { metrics: m, importance, pub, pubTest } = ai;
  return (
    <details className="card fold" id="aiDetails">
      <summary><h2>{t("ai.details.title")}</h2></summary>
      <div className="fold-body">
        <h3>{t("ai.details.maeTitle")}</h3>
        <p>
          {t("ai.details.mae", { model: num(m.mae_model_people), base: num(m.mae_baseline_week_people) })}
        </p>
        <p className="muted small">
          {t("ai.details.maePro", {
            model: pp(m.mae_model_pp), week: pp(m.mae_baseline_week_pp), w4: pp(m.mae_baseline_4w_pp), name: m.model_name,
          })}
        </p>

        <h3>{t("ai.details.dataTitle")}</h3>
        <p className="muted">
          {t("ai.details.data", {
            train: period(m.train_period), val: period(m.val_period), test: period(m.test_period), weather: weatherNote(m.weather_effect_note),
          })}
        </p>

        {importance && <FeatureImportance importance={importance} />}
        <HowItWorks />
        {pub && pubTest && <section className="card public-box section"><PublicCheck p={pub} test={pubTest} /></section>}
        <Limits m={m} />
      </div>
    </details>
  );
}
