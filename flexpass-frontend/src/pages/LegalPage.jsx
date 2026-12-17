// «Конфиденциальность» (#/privacy) и «Условия использования» (#/terms) — короткие черновики простым языком.
// Позже их проверит юрист. Числа (сроки, проценты) — из config.js, чтобы текст не разошёлся с правилами сайта.
// Тексты — в словаре (legal.*), структура одинаковая во всех языках.
import Layout from "../components/Layout.jsx";
import { CANCEL_FREE_MINUTES, LATE_CANCEL_REFUND, NO_SHOW_REFUND, MIN_AGE, PRICING } from "../lib/config.js";
import { t, tp } from "../i18n/index.js";

const pct = (x) => `${Math.round(x * 100)}%`;

// Список пунктов: ключи словаря → <li>
const Items = ({ keys }) => <ul>{keys.map((k) => <li key={k}>{t(k)}</li>)}</ul>;

function Privacy() {
  return (
    <>
      <h1>{t("legal.privacy.title")}</h1>
      <p className="muted small">{t("legal.draft")}</p>
      <h2>{t("legal.privacy.collectTitle")}</h2>
      <Items keys={["client", "profile", "money", "gym"].map((k) => `legal.privacy.collect.${k}`)} />
      <h2>{t("legal.privacy.notCollectTitle")}</h2>
      <p>{t("legal.privacy.notCollect")}</p>
      <h2>{t("legal.privacy.whyTitle")}</h2>
      <p>{t("legal.privacy.why")}</p>
      <h2>{t("legal.privacy.whoTitle")}</h2>
      <Items keys={["gym", "team", "third"].map((k) => `legal.privacy.who.${k}`)} />
      <h2>{t("legal.privacy.deleteTitle")}</h2>
      <p>{t("legal.privacy.delete")}</p>
      <h2>{t("legal.privacy.contactTitle")}</h2>
      <p>{t("legal.privacy.contact")}</p>
    </>
  );
}

function Terms() {
  const free = CANCEL_FREE_MINUTES === 60 ? t("legal.terms.hour") : tp("legal.terms.minutes", CANCEL_FREE_MINUTES);
  return (
    <>
      <h1>{t("legal.terms.title")}</h1>
      <p className="muted small">{t("legal.draft")}</p>
      <h2>{t("legal.terms.whatTitle")}</h2>
      <p>{t("legal.terms.what")}</p>
      <h2>{t("legal.terms.whoTitle")}</h2>
      <p>{t("legal.terms.who", { age: MIN_AGE })}</p>
      <h2>{t("legal.terms.cancelTitle")}</h2>
      <ul>
        <li>{t("legal.terms.cancelFree", { free })}</li>
        <li>{t("legal.terms.cancelLate", { pct: pct(LATE_CANCEL_REFUND) })}</li>
        <li>{t("legal.terms.noShow", { pct: pct(NO_SHOW_REFUND) })}</li>
      </ul>
      <h2>{t("legal.terms.gymsTitle")}</h2>
      <ul>
        <li>{t("legal.terms.gymPrices")}</li>
        <li>{t("legal.terms.commission", { pct: pct(PRICING.commission) })}</li>
        <li>{t("legal.terms.review")}</li>
        <li>{t("legal.terms.checkIn")}</li>
      </ul>
      <h2>{t("legal.terms.testTitle")}</h2>
      <p>{t("legal.terms.test")}</p>
    </>
  );
}

export default function LegalPage({ kind }) {
  const title = kind === "privacy" ? t("legal.pageTitle.privacy") : t("legal.pageTitle.terms");
  return (
    <Layout title={title}>
      <main className="container legal">{kind === "privacy" ? <Privacy /> : <Terms />}</main>
    </Layout>
  );
}
