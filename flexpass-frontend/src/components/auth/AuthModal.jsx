// Окно входа и регистрации — одно на весь сайт (его рисует Layout). Открывается кнопкой «Войти» в шапке
// и любым действием, которому нужен аккаунт (store.withLogin): после входа действие выполняется.
// Шаги регистрации: роль → телефон или email → код → пароль → данные (клиент: имя, год рождения,
// фитнес-профиль; зал: данные зала) → согласие. «Забыли пароль?»: телефон или email → код → новый пароль.
// В явном демо-режиме (?api=off) регистрации нет, есть «Войти как демо-клиент / демо-зал».
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Modal from "../Modal.jsx";
import GymFields, { EMPTY_GYM } from "./GymFields.jsx";
import { useStore } from "../../hooks/useStore.js";
import { DISTRICTS, districtName, GOALS, INTERESTS, TIMES, PASSWORD_MIN, MIN_AGE, START_BALANCE } from "../../lib/config.js";
import { som } from "../../lib/format.js";
import { t, tp, tr } from "../../i18n/index.js";

const MAX_FILE = 5 * 1024 * 1024;

// Телефон: +996 и 9 цифр (как проверяет сервер) — подсказка до отправки
const phoneOk = (s) => {
  let d = s.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("996")) d = d.slice(3);
  else if (d.length === 10 && d.startsWith("0")) d = d.slice(1);
  return d.length === 9;
};

function DemoChoice({ store, onDone }) {
  return (
    <>
      <p>{t("auth.demo.intro")}</p>
      <div className="role-cards">
        <button className="role-card" onClick={() => { store.demoSignIn("client"); onDone(); }}>
          <b>{t("auth.demo.client")}</b><span className="muted small">{t("auth.demo.clientNote", { sum: som(START_BALANCE) })}</span>
        </button>
        <button className="role-card" onClick={() => { store.demoSignIn("gym"); onDone("/gym"); }}>
          <b>{t("auth.demo.gym")}</b><span className="muted small">{t("auth.demo.gymNote")}</span>
        </button>
      </div>
      <p className="muted small" style={{ marginTop: 12 }}>{t("auth.demo.note")}</p>
    </>
  );
}

function LoginStep({ store, go, onDone }) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const u = await store.signIn(login, password);
      onDone(u.role === "gym" ? "/gym" : null);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <form className="settings" onSubmit={submit}>
      <label>{t("auth.login.contact")}<input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" placeholder={t("auth.login.contactHint")} required /></label>
      <label>{t("auth.password")}<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
      <div className="error">{error}</div>
      <button className="btn big" disabled={busy}>{t("auth.login.submit")}</button>
      <div className="auth-links">
        <button type="button" className="link-btn" onClick={() => go({ step: "contact", purpose: "reset" })}>{t("auth.login.forgot")}</button>
        <button type="button" className="link-btn" onClick={() => go({ step: "role" })}>{t("auth.login.noAccount")}</button>
      </div>
    </form>
  );
}

function RoleStep({ want, go }) {
  return (
    <>
      {want === "client" && <p className="muted small">{t("auth.role.wantClient")}</p>}
      {want === "gym" && <p className="muted small">{t("auth.role.wantGym")}</p>}
      <div className="role-cards">
        <button className="role-card" onClick={() => go({ step: "contact", purpose: "signup", role: "client" })}>
          <b>{t("auth.role.client")}</b><span className="muted small">{t("auth.role.clientNote")}</span>
        </button>
        <button className="role-card" onClick={() => go({ step: "contact", purpose: "signup", role: "gym" })}>
          <b>{t("auth.role.gym")}</b><span className="muted small">{t("auth.role.gymNote")}</span>
        </button>
      </div>
      <div className="auth-links">
        <button type="button" className="link-btn" onClick={() => go({ step: "login" })}>{t("auth.role.haveAccount")}</button>
      </div>
    </>
  );
}

function ContactStep({ store, flow, go }) {
  const [channel, setChannel] = useState(flow.channel || "phone");
  const [login, setLogin] = useState(flow.login || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (channel === "phone" && !phoneOk(login)) return setError(t("auth.contact.badPhone"));
    setBusy(true);
    setError("");
    try {
      const sent = await store.requestCode(flow.purpose, login);
      go({ step: "code", channel, login, sent, sentAt: Date.now() });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  const work = flow.role === "gym" ? "Work" : "";   // у зала — рабочий номер / почта
  return (
    <form className="settings" onSubmit={submit}>
      <div className="tabs">
        <button type="button" className={channel === "phone" ? "pill active" : "pill"} onClick={() => { setChannel("phone"); setLogin(""); }}>{t("auth.contact.phone")}</button>
        <button type="button" className={channel === "email" ? "pill active" : "pill"} onClick={() => { setChannel("email"); setLogin(""); }}>{t("auth.contact.email")}</button>
      </div>
      {channel === "phone"
        ? <label>{t(`auth.contact.phoneLabel${work}`)}<input type="tel" value={login} onChange={(e) => setLogin(e.target.value)} placeholder="+996 555 123 456" autoComplete="tel" required /></label>
        : <label>{t(`auth.contact.emailLabel${work}`)}<input type="email" value={login} onChange={(e) => setLogin(e.target.value)} placeholder="name@gmail.com" autoComplete="email" required /></label>}
      <p className="muted small">{t("auth.contact.codeHint")} {flow.purpose === "reset" ? t("auth.contact.resetHint") : t("auth.contact.signupHint")}</p>
      <div className="error">{error}</div>
      <button className="btn big" disabled={busy}>{t("auth.contact.submit")}</button>
      <div className="auth-links">
        <button type="button" className="link-btn" onClick={() => go({ step: flow.purpose === "reset" ? "login" : "role" })}>{t("auth.back")}</button>
      </div>
    </form>
  );
}

function CodeStep({ store, flow, go }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const wait = Math.max(0, Math.ceil((flow.sentAt + flow.sent.resend_in * 1000 - now) / 1000));
  const sms = flow.channel === "phone";

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await store.verifyCode(flow.purpose, flow.login, code);
      go({ step: "password", ticket: r.ticket });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  async function resend() {
    setError("");
    try {
      const sent = await store.requestCode(flow.purpose, flow.login);
      go({ sent, sentAt: Date.now() });
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <form className="settings" onSubmit={submit}>
      <p>{tr("auth.code.sent", { target: flow.sent.target, minutes: tp("auth.code.minutes", Math.round(flow.sent.expires_in / 60)) })}</p>
      {flow.sent.test_mode && (
        <div className="test-code" role="status">
          <b>{sms ? t("auth.code.testSms") : t("auth.code.testEmail")}</b>
          <span>{tr("auth.code.yourCode", { code: <span className="num">{flow.sent.test_code}</span> })}</span>
        </div>
      )}
      <label>{t("auth.code.label")}
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric"
          autoComplete="one-time-code" placeholder={t("auth.code.placeholder")} required />
      </label>
      <div className="error">{error}</div>
      <button className="btn big" disabled={busy || code.length !== 6}>{t("auth.code.submit")}</button>
      <div className="auth-links">
        <button type="button" className="link-btn" disabled={wait > 0} onClick={resend}>{wait > 0 ? t("auth.code.wait", { wait }) : t("auth.code.resend")}</button>
        <button type="button" className="link-btn" onClick={() => go({ step: "contact" })}>{sms ? t("auth.code.changePhone") : t("auth.code.changeEmail")}</button>
      </div>
    </form>
  );
}

function PasswordStep({ store, flow, go, onDone }) {
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (p1.length < PASSWORD_MIN) return setError(t("auth.pass.tooShort", { min: PASSWORD_MIN }));
    if (p1 !== p2) return setError(t("auth.pass.mismatch"));
    if (flow.purpose === "signup") return go({ step: flow.role === "gym" ? "gym" : "about", password: p1 });
    setBusy(true);
    try {
      const u = await store.resetPassword(flow.ticket, p1);
      onDone(u.role === "gym" ? "/gym" : null);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <form className="settings" onSubmit={submit}>
      <label>{flow.purpose === "reset" ? t("auth.pass.new") : t("auth.pass.create")}
        <input type="password" value={p1} onChange={(e) => setP1(e.target.value)} autoComplete="new-password" required />
      </label>
      <label>{t("auth.pass.repeat")}<input type="password" value={p2} onChange={(e) => setP2(e.target.value)} autoComplete="new-password" required /></label>
      <p className="muted small">{t("auth.pass.hint", { min: PASSWORD_MIN })}</p>
      <div className="error">{error}</div>
      <button className="btn big" disabled={busy}>{flow.purpose === "reset" ? t("auth.pass.saveAndLogin") : t("auth.next")}</button>
    </form>
  );
}

function Consent({ checked, onChange }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{tr("auth.consent", {}, {
        terms: (kids) => <Link to="/terms" target="_blank">{kids}</Link>,
        privacy: (kids) => <Link to="/privacy" target="_blank">{kids}</Link>,
      })}</span>
    </label>
  );
}

function NameFields({ form, set }) {
  return (
    <div className="price-fields">
      <label>{t("auth.field.firstName")}<input value={form.first_name} onChange={(e) => set({ first_name: e.target.value })} autoComplete="given-name" maxLength={40} required /></label>
      <label>{t("auth.field.lastName")}<input value={form.last_name} onChange={(e) => set({ last_name: e.target.value })} autoComplete="family-name" maxLength={40} required /></label>
    </div>
  );
}

const toggle = (list, x) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

function AboutStep({ store, flow, onDone }) {
  const [form, setForm] = useState({ first_name: "", last_name: "", birth_year: "", consent: false,
    profile: { goal: "", interests: [], times: [], district: "" } });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setProfile = (patch) => setForm((f) => ({ ...f, profile: { ...f.profile, ...patch } }));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (!form.consent) return setError(t("auth.consentMissing"));
    setBusy(true);
    setError("");
    try {
      await store.register({ ticket: flow.ticket, role: "client", password: flow.password, ...form,
        birth_year: Number(form.birth_year), profile: { ...form.profile, goal: form.profile.goal || null, district: form.profile.district || null } });
      onDone(null);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  const p = form.profile;
  return (
    <form className="settings" onSubmit={submit}>
      <NameFields form={form} set={set} />
      <label>{t("auth.field.birthYear")}<input type="number" inputMode="numeric" min="1920" max={new Date().getFullYear()} value={form.birth_year}
        onChange={(e) => set({ birth_year: e.target.value })} placeholder={t("auth.field.birthYearHint")} required /></label>
      <p className="muted small">{t("auth.about.minAge", { age: MIN_AGE })}</p>
      <fieldset>
        <legend>{t("auth.about.profile")}</legend>
        <p className="muted small">{t("auth.about.profileHint")}</p>
        <label>{t("auth.field.goal")}
          <select value={p.goal} onChange={(e) => setProfile({ goal: e.target.value })}>
            <option value="">{t("auth.field.anyGoal")}</option>
            {Object.entries(GOALS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <div className="small muted">{t("auth.about.interests")}</div>
        <div className="checks">
          {Object.entries(INTERESTS).map(([k, v]) => (
            <label className="check" key={k}><input type="checkbox" checked={p.interests.includes(k)} onChange={() => setProfile({ interests: toggle(p.interests, k) })} />{v}</label>
          ))}
        </div>
        <div className="small muted">{t("auth.about.times")}</div>
        <div className="checks">
          {Object.entries(TIMES).map(([k, v]) => (
            <label className="check" key={k}><input type="checkbox" checked={p.times.includes(k)} onChange={() => setProfile({ times: toggle(p.times, k) })} />{v}</label>
          ))}
        </div>
        <label>{t("auth.about.district")}
          <select value={p.district} onChange={(e) => setProfile({ district: e.target.value })}>
            <option value="">{t("auth.field.anyDistrict")}</option>
            {DISTRICTS.map((d) => <option key={d} value={d}>{districtName(d)}</option>)}
          </select>
        </label>
      </fieldset>
      <Consent checked={form.consent} onChange={(consent) => set({ consent })} />
      <div className="error">{error}</div>
      <button className="btn big" disabled={busy}>{t("auth.about.submit")}</button>
    </form>
  );
}

function GymStep({ store, flow, onDone }) {
  const [form, setForm] = useState({ first_name: "", last_name: "", consent: false });
  const [gym, setGym] = useState({ ...EMPTY_GYM, place_id: flow.placeId || null });
  const [file, setFile] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  function pickFile(e) {
    const f = e.target.files[0] || null;
    if (f && f.size > MAX_FILE) { setError(t("auth.gym.fileTooBig")); e.target.value = ""; return; }
    setError("");
    setFile(f);
  }
  async function submit(e) {
    e.preventDefault();
    if (!form.consent) return setError(t("auth.consentMissing"));
    setBusy(true);
    setError("");
    try {
      await store.register({ ticket: flow.ticket, role: "gym", password: flow.password, ...form, gym });
    } catch (err) {
      setError(err.message);
      setBusy(false);
      return;
    }
    if (file) await store.uploadDocument(file).catch(() => {}); // документ можно загрузить и потом, в кабинете
    onDone("/gym");
  }
  return (
    <form className="settings" onSubmit={submit}>
      <p className="muted small">{t("auth.gym.contactPerson")}</p>
      <NameFields form={form} set={set} />
      <GymFields value={gym} onChange={setGym} />
      <label>{t("auth.gym.file")}
        <input type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" onChange={pickFile} />
      </label>
      <p className="muted small">{t("auth.gym.fileNote")}</p>
      <Consent checked={form.consent} onChange={(consent) => set({ consent })} />
      <div className="error">{error}</div>
      <button className="btn big" disabled={busy}>{t("auth.gym.submit")}</button>
    </form>
  );
}

// Заголовок окна по шагу — ключи словаря (текст берём при рисовании)
const TITLES = {
  demo: "auth.title.demo", login: "auth.title.login", role: "auth.title.signup", contact: "auth.title.signup", code: "auth.code.label",
  password: "auth.password", about: "auth.title.about", gym: "auth.title.gym",
};

function Body({ store, prompt, onClose }) {
  const navigate = useNavigate();
  const first = !store.IS_SERVER ? "demo" : prompt.start === "gym" ? "contact" : prompt.start;
  const [flow, setFlow] = useState({ step: first, purpose: first === "contact" ? "signup" : null,
    role: prompt.start === "gym" ? "gym" : null, placeId: prompt.placeId || null });
  const go = (patch) => setFlow((f) => ({ ...f, ...patch }));
  function onDone(path) {
    store.closeLogin(true);
    if (path) navigate(path);
  }
  const title = flow.purpose === "reset" && ["contact", "code", "password"].includes(flow.step) ? t("auth.pass.new")
    : flow.step === "contact" && flow.role === "gym" ? t("auth.title.gymSignup") : t(TITLES[flow.step]);
  const props = { store, flow, go, onDone };
  return (
    <>
      <div className="modal-head">
        <h3>{title}</h3>
        <button className="close" aria-label={t("auth.close")} onClick={onClose}>×</button>
      </div>
      {flow.step === "demo" && <DemoChoice store={store} onDone={onDone} />}
      {flow.step === "login" && <LoginStep {...props} />}
      {flow.step === "role" && <RoleStep want={prompt.want} go={go} />}
      {flow.step === "contact" && <ContactStep {...props} />}
      {flow.step === "code" && <CodeStep {...props} />}
      {flow.step === "password" && <PasswordStep {...props} />}
      {flow.step === "about" && <AboutStep {...props} />}
      {flow.step === "gym" && <GymStep {...props} />}
    </>
  );
}

export default function AuthModal() {
  const store = useStore();
  const prompt = store.loginPrompt();
  const close = () => store.closeLogin(false);
  return (
    <Modal open={Boolean(prompt)} onClose={close} className="modal auth-modal" id="authModal">
      {prompt && <Body store={store} prompt={prompt} onClose={close} />}
    </Modal>
  );
}
