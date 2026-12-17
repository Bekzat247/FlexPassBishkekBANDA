// Переключатель языка в шапке: RU | KY | EN. Выбор хранится в localStorage (fp_lang), <html lang> меняется.
import { LANGS, LANG_NAMES, setLang, useT } from "../i18n/index.js";

export default function LangPicker() {
  const { t, lang } = useT();
  return (
    <span className="lang-pick" role="group" aria-label={t("langPicker.label")}>
      {LANGS.map((l) => (
        <button key={l} type="button" lang={l} className={l === lang ? "active" : undefined}
          aria-pressed={l === lang} onClick={() => setLang(l)}>{LANG_NAMES[l]}</button>
      ))}
    </span>
  );
}
