// Аккаунт в «Профиле» (клиент) и в кабинете зала (владелец): данные, фитнес-профиль, смена пароля, выход,
// «Удалить аккаунт». В демо-режиме — только «Выйти» (данных аккаунта нет, всё в этом браузере).
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useStore } from "../../hooks/useStore.js";
import { DISTRICTS, districtName, GOALS, INTERESTS, TIMES, PASSWORD_MIN } from "../../lib/config.js";
import { t } from "../../i18n/index.js";

const toggle = (list, x) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

function ProfileForm({ store, u }) {
  const [form, setForm] = useState({ first_name: u.first_name, last_name: u.last_name, birth_year: u.birth_year || "",
    profile: { goal: "", interests: [], times: [], district: "", ...u.profile } });
  const [msg, setMsg] = useState(null);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setProfile = (patch) => setForm((f) => ({ ...f, profile: { ...f.profile, ...patch } }));
  const client = u.role === "client";
  async function submit(e) {
    e.preventDefault();
    try {
      const body = { first_name: form.first_name, last_name: form.last_name };
      if (client) {
        body.birth_year = Number(form.birth_year);
        body.profile = { ...form.profile, goal: form.profile.goal || null, district: form.profile.district || null };
      }
      await store.updateProfile(body);
      setMsg({ cls: "ok", text: t("account.saved") });
    } catch (err) {
      setMsg({ cls: "warn", text: err.message });
    }
  }
  const p = form.profile;
  return (
    <form className="settings" onSubmit={submit}>
      <div className="price-fields">
        <label>{t("auth.field.firstName")}<input value={form.first_name || ""} onChange={(e) => set({ first_name: e.target.value })} maxLength={40} /></label>
        <label>{t("auth.field.lastName")}<input value={form.last_name || ""} onChange={(e) => set({ last_name: e.target.value })} maxLength={40} /></label>
      </div>
      {client && (
        <>
          <label>{t("auth.field.birthYear")}<input type="number" inputMode="numeric" value={form.birth_year} onChange={(e) => set({ birth_year: e.target.value })} /></label>
          <label>{t("auth.field.goal")}
            <select value={p.goal || ""} onChange={(e) => setProfile({ goal: e.target.value })}>
              <option value="">{t("auth.field.anyGoal")}</option>
              {Object.entries(GOALS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <div className="checks">
            {Object.entries(INTERESTS).map(([k, v]) => (
              <label className="check" key={k}><input type="checkbox" checked={p.interests.includes(k)} onChange={() => setProfile({ interests: toggle(p.interests, k) })} />{v}</label>
            ))}
          </div>
          <div className="checks">
            {Object.entries(TIMES).map(([k, v]) => (
              <label className="check" key={k}><input type="checkbox" checked={p.times.includes(k)} onChange={() => setProfile({ times: toggle(p.times, k) })} />{v}</label>
            ))}
          </div>
          <label>{t("auth.field.district")}
            <select value={p.district || ""} onChange={(e) => setProfile({ district: e.target.value })}>
              <option value="">{t("auth.field.anyDistrict")}</option>
              {DISTRICTS.map((d) => <option key={d} value={d}>{districtName(d)}</option>)}
            </select>
          </label>
        </>
      )}
      {msg && <div className={`small ${msg.cls}`}>{msg.text}</div>}
      <button className="btn">{t("account.save")}</button>
    </form>
  );
}

function PasswordForm({ store }) {
  const [form, setForm] = useState({ old: "", p1: "", p2: "" });
  const [msg, setMsg] = useState(null);
  async function submit(e) {
    e.preventDefault();
    if (form.p1.length < PASSWORD_MIN) return setMsg({ cls: "warn", text: t("auth.pass.tooShort", { min: PASSWORD_MIN }) });
    if (form.p1 !== form.p2) return setMsg({ cls: "warn", text: t("auth.pass.mismatch") });
    try {
      await store.changePassword(form.old, form.p1);
      setForm({ old: "", p1: "", p2: "" });
      setMsg({ cls: "ok", text: t("account.passwordChanged") });
    } catch (err) {
      setMsg({ cls: "warn", text: err.message });
    }
  }
  return (
    <form className="settings" onSubmit={submit}>
      <label>{t("account.currentPassword")}<input type="password" autoComplete="current-password" value={form.old} onChange={(e) => setForm({ ...form, old: e.target.value })} /></label>
      <div className="price-fields">
        <label>{t("auth.pass.new")}<input type="password" autoComplete="new-password" value={form.p1} onChange={(e) => setForm({ ...form, p1: e.target.value })} /></label>
        <label>{t("account.again")}<input type="password" autoComplete="new-password" value={form.p2} onChange={(e) => setForm({ ...form, p2: e.target.value })} /></label>
      </div>
      {msg && <div className={`small ${msg.cls}`}>{msg.text}</div>}
      <button className="btn ghost">{t("account.changePassword")}</button>
    </form>
  );
}

function DeleteForm({ store, onDeleted }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  if (!open) return <button className="link-btn danger" onClick={() => setOpen(true)}>{t("account.delete")}</button>;
  async function submit(e) {
    e.preventDefault();
    try {
      await store.deleteAccount(password);
      onDeleted();
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <form className="settings delete-box" onSubmit={submit}>
      <p className="small">{t("account.deleteWarn")}</p>
      <label>{t("account.deletePassword")}<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      <div className="error">{error}</div>
      <div className="row">
        <button type="button" className="btn ghost" onClick={() => setOpen(false)}>{t("account.keep")}</button>
        <button className="btn danger">{t("account.deleteForever")}</button>
      </div>
    </form>
  );
}

export default function AccountCard() {
  const store = useStore();
  const navigate = useNavigate();
  const u = store.user();
  if (!u) return null;
  async function out() {
    await store.signOut();
    navigate("/");
  }
  if (!store.IS_SERVER) {
    return (
      <section className="card" id="account">
        <h2>{t("account.titleDemo")}</h2>
        <p className="muted small">{t("account.demoNote", { name: u.name })}</p>
        <button className="btn ghost" onClick={out}>{t("account.logout")}</button>
      </section>
    );
  }
  return (
    <section className="card" id="account">
      <h2>{t("account.title")}</h2>
      <p className="small">
        <b>{u.first_name} {u.last_name}</b> · {u.phone || u.email}
        {u.role === "client" && u.birth_year ? ` · ${t("account.born", { year: u.birth_year })}` : ""}
      </p>
      <details className="fold"><summary>{t("account.edit")}</summary><ProfileForm key={u.id} store={store} u={u} /></details>
      <details className="fold"><summary>{t("account.changePassword")}</summary><PasswordForm store={store} /></details>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", marginTop: 12 }}>
        <button className="btn ghost" onClick={out}>{t("account.logout")}</button>
        <DeleteForm store={store} onDeleted={() => navigate("/")} />
      </div>
    </section>
  );
}
