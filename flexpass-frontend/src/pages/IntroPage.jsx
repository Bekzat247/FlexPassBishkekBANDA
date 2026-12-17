import { useEffect, useState } from "react";
import LangPicker from "../components/LangPicker.jsx";
import ThemePicker from "../components/ThemePicker.jsx";
import { t } from "../i18n/index.js";

const SLIDES = ["discover", "pricing", "access"];

function BrandVisual() {
  return (
    <div className="intro-brand-visual">
      <div className="intro-mark" aria-hidden="true"><i /><i /><i /></div>
      <div className="intro-wordmark">Flex<span>Pass</span></div>
      <p>{t("intro.visual.brandNote")}</p>
      <div className="intro-orbit orbit-one" />
      <div className="intro-orbit orbit-two" />
    </div>
  );
}

function PricingVisual() {
  const bars = [26, 40, 35, 54, 72, 46, 31, 24, 49, 68, 43, 29];
  return (
    <div className="intro-demo-card intro-pricing-visual">
      <div className="intro-demo-head">
        <div><span className="intro-live-dot" />{t("intro.visual.liveForecast")}</div>
        <span className="intro-demo-badge">{t("intro.visual.today")}</span>
      </div>
      <div className="intro-chart">
        {bars.map((height, index) => <i key={index} style={{ "--bar-height": `${height}%`, "--bar-index": index }} />)}
      </div>
      <div className="intro-chart-labels"><span>07:00</span><span>12:00</span><span>18:00</span><span>22:00</span></div>
      <div className="intro-price-row">
        <div><small>{t("intro.visual.quietHour")}</small><b>{t("intro.visual.lowPrice")}</b></div>
        <span>{t("intro.visual.available")}</span>
      </div>
    </div>
  );
}

function AccessVisual() {
  return (
    <div className="intro-demo-card intro-pass-visual">
      <div className="intro-pass-top"><span className="intro-pass-chip">FP</span><span>FlexPass</span></div>
      <div className="intro-pass-title">{t("intro.visual.passTitle")}</div>
      <p>{t("intro.visual.passNote")}</p>
      <div className="intro-pass-code" aria-hidden="true">
        {Array.from({ length: 49 }, (_, index) => <i key={index} className={(index * 7 + index % 4) % 3 === 0 ? "on" : ""} />)}
      </div>
      <span className="intro-pass-status"><i />{t("intro.visual.ready")}</span>
    </div>
  );
}

function SlideVisual({ step }) {
  if (step === 1) return <PricingVisual />;
  if (step === 2) return <AccessVisual />;
  return <BrandVisual />;
}

export default function IntroPage({ onFinish }) {
  const [step, setStep] = useState(0);
  const slide = SLIDES[step];
  const last = step === SLIDES.length - 1;
  const pageTitle = t("intro.pageTitle");

  useEffect(() => {
    document.title = pageTitle;
  }, [pageTitle]);

  function next() {
    if (last) onFinish();
    else setStep((current) => current + 1);
  }

  return (
    <main className="intro-page">
      <div className="intro-atmosphere" aria-hidden="true" />
      <div className="intro-frame">
        <header className="intro-header">
          <a className="intro-logo" href="#/" aria-label="FlexPass">Flex<span>Pass</span><i /></a>
          <div className="intro-tools">
            <LangPicker />
            <ThemePicker />
            <button type="button" className="intro-skip" onClick={onFinish}>{t("intro.skip")}</button>
          </div>
        </header>

        <section className="intro-stage" aria-live="polite">
          <div className="intro-copy" key={slide}>
            <div className="intro-eyebrow"><i />{t("intro.eyebrow")}</div>
            <div className="intro-step">{t("intro.step", { current: step + 1, total: SLIDES.length })}</div>
            <h1>{t(`intro.slides.${slide}.title`)} <em>{t(`intro.slides.${slide}.accent`)}</em></h1>
            <p className="intro-description">{t(`intro.slides.${slide}.body`)}</p>
            <div className="intro-actions">
              {step > 0 && <button className="btn ghost intro-back" type="button" onClick={() => setStep((current) => current - 1)}>{t("intro.back")}</button>}
              <button className="btn intro-next" type="button" onClick={next}>
                {last ? t("intro.start") : t("intro.next")}<span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
          <div className="intro-art" key={`visual-${step}`}><SlideVisual step={step} /></div>
        </section>

        <footer className="intro-footer">
          <div className="intro-stats">
            {["price", "balance", "forecast"].map((item) => (
              <div className="intro-stat" key={item}>
                <b>{t(`intro.stats.${item}`)}</b><span>{t(`intro.stats.${item}Note`)}</span>
              </div>
            ))}
          </div>
          <div className="intro-progress" aria-label={t("intro.step", { current: step + 1, total: SLIDES.length })}>
            {SLIDES.map((item, index) => (
              <button key={item} type="button" aria-label={t("intro.step", { current: index + 1, total: SLIDES.length })}
                aria-current={index === step ? "step" : undefined} onClick={() => setStep(index)} />
            ))}
          </div>
        </footer>
      </div>
    </main>
  );
}
