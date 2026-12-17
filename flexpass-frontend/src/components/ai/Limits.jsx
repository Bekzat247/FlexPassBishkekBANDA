// «Ограничения — честно»: что модель на синтетике НЕ показывает.
//   m — metrics.json
import { t } from "../../i18n/index.js";
import { weatherNote } from "./aiFormat.js";

export default function Limits({ m }) {
  const items = [
    t("ai.limits.synthetic"),
    t("ai.limits.weather", { note: weatherNote(m.weather_effect_note) }),
    t("ai.limits.avg4w"),
    t("ai.limits.test"),
    t("ai.limits.ownData"),
  ];
  return (
    <section className="card limits section">
      <h2>{t("ai.limits.title")}</h2>
      <ul id="limits">{items.map((text) => <li key={text}>{text}</li>)}</ul>
    </section>
  );
}
