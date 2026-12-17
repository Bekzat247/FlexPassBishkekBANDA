// «Данные зала» в кабинете владельца: место, район, вместимость, часы, абонементы, юридические данные
// и фото документа. Цены и места для клиентов FlexPass — в «Цены и места» (SettingsForm).
import { useEffect, useState } from "react";
import * as store from "../../lib/store.js";
import GymFields from "../auth/GymFields.jsx";
import { t } from "../../i18n/index.js";

const CATEGORY = { gym: "fitness", yoga: "yoga", pilates: "pilates" };
const MAX_FILE = 5 * 1024 * 1024;

// Зал с сервера → поля формы (close_hour в базе — начало последнего часа, в форме — время закрытия)
function toForm(gym, legal) {
  return {
    place_id: gym.place_id, category: CATEGORY[gym.type] || "fitness", name: gym.name, address: gym.address || "",
    district: gym.district, capacity: gym.capacity, open_hour: gym.open_hour, close_hour: gym.close_hour + 1,
    memberships: gym.memberships || [], legal: { org_name: "", inn: "", license_no: "", ...legal },
  };
}

export default function GymProfile({ gym }) {
  const [form, setForm] = useState(null);
  const [legal, setLegal] = useState(null);
  const [msg, setMsg] = useState(null);
  const [fileMsg, setFileMsg] = useState(null);

  useEffect(() => {
    store.myGymDetails().then((d) => { setLegal(d.legal); setForm(toForm(d.gym, d.legal)); },
      (err) => setMsg({ cls: "warn", text: err.message }));
  }, [gym.id]);

  if (gym.is_demo) return null; // зал-пример: данные не меняются
  async function submit(e) {
    e.preventDefault();
    try {
      await store.saveGymProfile({ ...form, legal: { org_name: form.legal.org_name, inn: form.legal.inn, license_no: form.legal.license_no } });
      setMsg({ cls: "ok", text: t("admin.profile.saved") });
    } catch (err) {
      setMsg({ cls: "warn", text: err.message });
    }
  }
  async function upload(e) {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > MAX_FILE) return setFileMsg({ cls: "warn", text: t("admin.profile.fileTooBig") });
    try {
      await store.uploadDocument(f);
      const d = await store.myGymDetails();
      setLegal(d.legal);
      setFileMsg({ cls: "ok", text: t("admin.profile.uploaded") });
    } catch (err) {
      setFileMsg({ cls: "warn", text: err.message });
    }
  }
  return (
    <section className="card" id="secProfile">
      <h2>{t("admin.profile.title")}</h2>
      {!form ? <p className="muted small">{msg ? msg.text : t("admin.profile.loading")}</p> : (
        <form onSubmit={submit}>
          <GymFields value={form} onChange={setForm} withPrices={false} lockPlace={Boolean(form.place_id)} />
          {msg && <div className={`small ${msg.cls}`} style={{ marginTop: 8 }}>{msg.text}</div>}
          <button className="btn" style={{ marginTop: 12 }}>{t("admin.profile.save")}</button>
        </form>
      )}
      <div className="settings" style={{ marginTop: 16 }}>
        <label>{t("admin.profile.doc")}
          <input type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" onChange={upload} />
        </label>
        <div className="small">
          {fileMsg ? <span className={fileMsg.cls}>{fileMsg.text}</span>
            : legal?.has_document ? <span className="ok">{t("admin.profile.hasDoc")}</span>
              : <span className="muted">{t("admin.profile.noDoc")}</span>}
        </div>
      </div>
    </section>
  );
}
