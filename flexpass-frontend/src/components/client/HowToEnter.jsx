// Как клиент заходит в зал (docs/SPEC.md §2.4) — вкладка «Профиль»
import { t, tr } from "../../i18n/index.js";

export default function HowToEnter() {
  return (
    <section className="section card">
      <h2>{t("client.enter.title")}</h2>
      <ul className="enter-list">
        <li>{tr("client.enter.now")}</li>
        <li>{tr("client.enter.later")}</li>
        <li>{tr("client.enter.noFaceId")}</li>
      </ul>
    </section>
  );
}
