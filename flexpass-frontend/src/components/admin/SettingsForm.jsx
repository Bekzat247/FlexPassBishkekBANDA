// «Цены и места»: минимальная и максимальная цена, мест для наших клиентов в час, закрытые часы.
// Поля «неуправляемые» (defaultValue): значения читаем из формы, как в старой версии.
// Подсказку «вы получите от … до …» обновляем на каждую цифру, а сохраняем по событию change
// браузера — когда число введено (ушли из поля, Enter, стрелки) или нажат флажок.
import { useEffect, useRef, useState } from "react";
import { HOURS } from "../../lib/config.js";
import { gymShare } from "../../lib/pricing.js";
import * as store from "../../lib/store.js";
import ManageCta from "./ManageCta.jsx";
import { som, hh } from "../../lib/format.js";
import { COMMISSION, validateSettings } from "./logic.js";
import { t, tr } from "../../i18n/index.js";

// Настройки из полей формы (у полей есть name)
function readForm(form) {
  const data = new FormData(form);
  return {
    price_min: Number(data.get("price_min")),
    price_max: Number(data.get("price_max")),
    max_our_per_hour: Number(data.get("max_our_per_hour")),
    closed_hours: data.getAll("closed_hours").map(Number),
  };
}

// Подсказка под ценами: сколько получит зал
function ShareHint({ s }) {
  if (validateSettings(s)) return null; // неверные цены — подсказки нет
  // <m>…</m> — серая приписка про комиссию
  return tr("admin.settings.share", { min: som(gymShare(s.price_min)), max: som(gymShare(s.price_max)), fee: COMMISSION },
    { m: (kids) => <span className="muted">{kids}</span> });
}

export default function SettingsForm({ gym, canManage }) {
  const formRef = useRef(null);
  const [initial, setInitial] = useState(() => store.gymSettings(gym)); // чем заполнены поля
  const [formKey, setFormKey] = useState(0);  // новый key — форма создаётся заново с initial
  const [draft, setDraft] = useState(initial); // что сейчас в полях — для подсказки
  const [msg, setMsg] = useState(null);         // { text, cls }

  async function save() {
    const s = readForm(formRef.current);
    const error = validateSettings(s);
    setDraft(s);
    if (error) {
      setMsg({ text: t("admin.settings.notSaved", { error }), cls: "warn" });
      return;
    }
    if (!canManage) return;
    try {
      await store.saveGymSettings(gym.id, s);
    } catch (err) {
      setMsg({ text: t("admin.settings.notSaved", { error: err.message }), cls: "warn" });
      return;
    }
    setMsg({ text: t("admin.settings.saved"), cls: "ok" });
  }

  // Событие change браузера. В React onChange срабатывает на каждую цифру, поэтому подписываемся сами.
  // Без списка зависимостей: после каждой отрисовки — свежая функция save и та форма, что сейчас на экране.
  useEffect(() => {
    const form = formRef.current;
    form.addEventListener("change", save);
    return () => form.removeEventListener("change", save);
  });

  // «Вернуть цены по умолчанию»
  async function reset() {
    if (!canManage) return;
    try {
      await store.resetGymSettings(gym.id);
    } catch (err) {
      setMsg({ text: err.message, cls: "warn" });
      return;
    }
    const s = store.gymSettings(gym);
    setInitial(s);
    setDraft(s);
    setFormKey((k) => k + 1);
    setMsg({ text: t("admin.settings.resetDone"), cls: "ok" });
  }

  return (
    <section className="card" id="secPrices">
      <h2>{t("admin.settings.title")}</h2>
      <form id="settingsForm" className="settings" key={formKey} ref={formRef}
        onInput={() => setDraft(readForm(formRef.current))}>
        <fieldset className="plain" disabled={!canManage}>
        <div className="price-fields">
          <label>{t("admin.settings.min")}
            <input type="number" id="sMin" name="price_min" min="1" step="10" inputMode="numeric" defaultValue={initial.price_min} /></label>
          <label>{t("admin.settings.max")}
            <input type="number" id="sMax" name="price_max" min="1" step="10" inputMode="numeric" defaultValue={initial.price_max} /></label>
        </div>
        <div id="sShare" className="share-hint"><ShareHint s={draft} /></div>
        <label>{t("admin.settings.quota")}
          <input type="number" id="sQuota" name="max_our_per_hour" min="0" step="1" inputMode="numeric" defaultValue={initial.max_our_per_hour} /></label>
        <fieldset>
          <legend>{t("admin.settings.closed")}</legend>
          <div id="sHours" className="hour-checks">
            {HOURS.map((h) => (
              <label className="hour-check" key={h}>
                <input type="checkbox" name="closed_hours" value={h} defaultChecked={initial.closed_hours.includes(h)} />{hh(h)}
              </label>
            ))}
          </div>
        </fieldset>
        </fieldset>
        <div id="sMsg" className="small">{msg && <span className={msg.cls}>{msg.text}</span>}</div>
        {canManage
          ? <button type="button" id="sReset" className="btn ghost" onClick={reset}>{t("admin.settings.reset")}</button>
          : <ManageCta />}
      </form>
    </section>
  );
}
