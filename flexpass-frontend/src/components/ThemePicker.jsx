// Переключатель темы в шапке: «Как в системе», «Светлая», «Тёмная». Сама тема — в скрипте index.html (window.fpTheme).
import { useEffect, useState } from "react";
import { t } from "../i18n/index.js";

export default function ThemePicker() {
  const [choice, setChoice] = useState(() => window.fpTheme.choice());
  useEffect(() => {
    const update = () => setChoice(window.fpTheme.choice()); // выбор в другой вкладке
    window.addEventListener("fp-theme", update);
    return () => window.removeEventListener("fp-theme", update);
  }, []);
  return (
    <span className="theme-pick">
      <select aria-label={t("theme.label")} value={choice}
        onChange={(e) => { setChoice(e.target.value); window.fpTheme.set(e.target.value); }}>
        <option value="system">{t("theme.system")}</option>
        <option value="light">{t("theme.light")}</option>
        <option value="dark">{t("theme.dark")}</option>
      </select>
    </span>
  );
}
