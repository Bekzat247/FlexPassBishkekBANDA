// «Как это работает»: 4 шага от данных до цены визита (тексты — ai.how.s1…s4 в словаре)
import { t } from "../../i18n/index.js";

const STEPS = ["s1", "s2", "s3", "s4"];

export default function HowItWorks() {
  return (
    <section className="section">
      <h3>{t("ai.how.title")}</h3>
      <div className="steps" style={{ marginTop: 16 }}>
        {STEPS.map((s, i) => (
          <div key={s} className="card step-card">
            <div className="n">{i + 1}</div>
            <h3>{t(`ai.how.${s}.title`)}</h3>
            <p className="muted">{t(`ai.how.${s}.text`)}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
