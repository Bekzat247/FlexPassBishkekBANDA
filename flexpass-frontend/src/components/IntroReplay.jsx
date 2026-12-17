import { resetIntro } from "../lib/intro.js";
import { t } from "../i18n/index.js";

export default function IntroReplay() {
  function replay() {
    resetIntro();
    window.location.reload();
  }

  return (
    <section className="card intro-replay">
      <div><h2>{t("intro.replayTitle")}</h2><p className="muted small">{t("intro.replayNote")}</p></div>
      <button type="button" className="link-btn" onClick={replay}>{t("intro.replay")}</button>
    </section>
  );
}
