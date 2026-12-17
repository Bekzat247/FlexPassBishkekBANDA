// Хранилище сайта: аккаунт, баланс, тариф, брони, настройки залов, «сейчас в зале».
// Один интерфейс для всего остального кода, серверный и явный демо-режимы:
// - сервер: бэкенд FastAPI + PostgreSQL (репозиторий flexpass-backend, lib/api.js) — данные общие для всех браузеров,
//   вход по телефону или email и паролю, сессия — токен в localStorage (fp_session);
// - демо: включается только через ?api=off, данные в localStorage этого браузера; «войти» можно только
//   как демо-клиент или демо-зал (fp_demo_user), регистрация — только в серверной версии.
// Если API не отвечает и демо не выбрано, приложение показывает ошибку вместо локальных данных.
// Смотреть можно всё без входа; вход нужен для действий (бронь, пополнение, управление своим залом).
// На сервере состояние читаем по таймеру и после каждого действия; чтение для страниц — синхронное.
import { START_BALANCE } from "./config.js";
import { gymShare, cancelTerms, noShowRefund } from "./pricing.js";
import { quote, settle } from "./payments.js";
import { lang, t } from "../i18n/index.js";
import { IS_SERVER, IS_DEMO, API_BASE, SERVER_DOWN, api } from "./api.js";
import { bishkekNow } from "./clock.js";

export { IS_SERVER, IS_DEMO, API_BASE, SERVER_DOWN };

const POLL_SECONDS = 15;
const KEYS = {
  balance: "fp_balance", tariff: "fp_tariff", bookings: "fp_bookings",
  settings: "fp_gym_settings", people: "fp_people_now", visits: "fp_marked_visits", payments: "fp_payments",
  user: "fp_demo_user",   // демо: кто «вошёл» в этом браузере — { role: "client" | "gym" }
};
const SESSION_KEY = "fp_session";   // сервер: токен сессии после входа (в базе — только его хэш)
export const DEMO_GYM_ID = "g1";    // демо-зал: им управляет «демо-владелец»

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));

// Подписка на изменения: в этой вкладке и в других (событие storage).
const listeners = [];
const notify = () => listeners.forEach((cb) => cb());
window.addEventListener("storage", (e) => {
  if (e.key === SESSION_KEY) { refresh(); return; }   // вошли или вышли в другой вкладке
  if (e.key === null || e.key.startsWith("fp_")) notify();
});
// Возвращает функцию «отписаться» — её вызывает хук useStore, когда компонент исчезает
export function onChange(cb) {
  listeners.push(cb);
  return () => {
    const i = listeners.indexOf(cb);
    if (i >= 0) listeners.splice(i, 1);
  };
}

// ---------- Сервер: связь с бэкендом ----------

let srv = { site: null, settings: {}, live: {}, slots: [], me: null, watched: null, gymList: null,
  preview: true, syncedAt: null, error: null, send: { sms: "test", email: "test" } };
const token = () => localStorage.getItem(SESSION_KEY) || "";

// Мой аккаунт. Токен не принят (вышли в другом месте, сессия кончилась) — забываем его.
async function loadMe() {
  if (!token()) return null;
  try {
    return await api("/api/me", { token: token() });
  } catch (err) {
    if (err.status !== 401) throw err;
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
}

async function refreshServer() {
  try {
    const me = await loadMe();
    const [state, gym, pays] = await Promise.all([
      api("/api/state", { token: token() }),
      srv.watched ? api(`/api/admin/gyms/${srv.watched}/bookings`, { token: token() }).catch(() => null) : null,
      me?.user?.role === "client" ? api("/api/me/payments", { token: token() }).catch(() => null) : null,
    ]);
    srv = { ...srv, settings: state.settings, live: state.people_now, slots: state.slots, me,
      payments: pays ? pays.payments : [], gymList: gym ? gym.bookings : null, preview: gym ? gym.preview : true,
      syncedAt: new Date(), error: null };
  } catch (err) {
    srv.error = err.message;   // DemoBanner покажет «Нет связи с сервером FlexPass: …» на языке сайта
  }
  notify();
}

// Действие на сервере: ошибку бросаем дальше (её текст покажет страница), состояние перечитываем всегда
async function act(path, opts) {
  try {
    return await api(path, { ...opts, token: token() });
  } finally {
    await refreshServer();
  }
}

export const serverSite = () => srv.site;
export const serverStatus = () => ({ syncedAt: srv.syncedAt, error: srv.error });
// Как уходят коды: { sms: "test", email: "test" | "smtp" } — «тест» показываем на экране
export const sendModes = () => srv.send;

// Залы и прогноз заново (после входа или выхода: владелец видит свой зал «на проверке»)
let siteVersion = 0;
export const siteKey = () => `site:${siteVersion}`;
export async function reloadSite() {
  if (!IS_SERVER) return;
  srv.site = await api("/api/site", { token: token() });
  siteVersion += 1;
}

export async function refresh() {
  if (IS_SERVER) return refreshServer();
  settleDemoNoShows();
}

// Начать работу: первая загрузка и опрос по таймеру (в демо — проверка неявок раз в 30 секунд).
let starting = null;
export function start() {
  if (!starting) {
    starting = (async () => {
      if (IS_SERVER) {
        const health = await api("/api/health").catch(() => null);
        if (health?.send) srv.send = health.send;
        await refreshServer();
        await reloadSite();
        if (!srv.syncedAt) throw new Error(srv.error);
      } else {
        settleDemoNoShows();
      }
      setInterval(refresh, (IS_SERVER ? POLL_SECONDS : 30) * 1000);
    })();
    starting.catch(() => { starting = null; }); // не получилось — при следующем заходе попробуем снова
  }
  return starting;
}

// ---------- Аккаунт ----------

// Кто вошёл: { role: "client" | "gym", name, … } или null.
export function user() {
  if (IS_SERVER) return srv.me?.user || null;
  const u = read(KEYS.user, null);
  if (!u) return null;
  return u.role === "gym"
    ? { role: "gym", name: t("demoUser.gym"), first_name: t("demoUser.gym"), is_demo: true }
    : { role: "client", name: t("demoUser.client"), first_name: t("demoUser.client"), is_demo: true,
      profile: { interests: ["fitness", "yoga"], times: ["day"], district: null } };
}
export const role = () => user()?.role || null;

// Зал владельца: на сервере — из /api/me (в том числе «на проверке»), в демо — демо-зал.
export function myGym() {
  if (IS_SERVER) return srv.me?.gym || null;
  return role() === "gym" ? { id: DEMO_GYM_ID, status: "approved" } : null;
}

// Может ли тот, кто сейчас вошёл, управлять этим залом («Пришёл», «сейчас в зале», цены)
export const canManage = (gymId) => role() === "gym" && myGym()?.id === gymId;

// Сессия после входа или регистрации: запоминаем токен, перечитываем всё
async function startSession(res) {
  localStorage.setItem(SESSION_KEY, res.token);
  await refreshServer();
  await reloadSite();
  notify();
  return res.user;
}

export async function signIn(login, password) {
  return startSession(await api("/api/auth/login", { method: "POST", body: { login, password } }));
}

// Демо: «Войти как демо-клиент / демо-зал» — без пароля, только в этом браузере
export function demoSignIn(asRole) {
  save(KEYS.user, { role: asRole });
  notify();
  return user();
}

export async function signOut() {
  if (IS_SERVER) {
    const t = token();
    localStorage.removeItem(SESSION_KEY);
    if (t) await api("/api/auth/logout", { method: "POST", token: t }).catch(() => {});
    await refreshServer();
    await reloadSite();
  } else {
    localStorage.removeItem(KEYS.user);
  }
  notify();
}

// Код подтверждения: purpose — "signup" (регистрация) или "reset" («Забыли пароль?»)
// lang — письмо с кодом придёт на языке сайта
export const requestCode = (purpose, login) => api("/api/auth/code", { method: "POST", body: { purpose, login, lang: lang() } });
export const verifyCode = (purpose, login, code) => api("/api/auth/verify", { method: "POST", body: { purpose, login, code } });
export async function register(body) {
  return startSession(await api("/api/auth/register", { method: "POST", body }));
}
export async function resetPassword(ticket, password) {
  return startSession(await api("/api/auth/reset", { method: "POST", body: { ticket, password } }));
}
export const updateProfile = (body) => act("/api/me", { method: "PATCH", body });
export const changePassword = (oldPassword, newPassword) =>
  act("/api/me/password", { method: "POST", body: { old_password: oldPassword, new_password: newPassword } });
export async function deleteAccount(password) {
  await api("/api/me/delete", { method: "POST", body: { password }, token: token() });
  localStorage.removeItem(SESSION_KEY);
  await refreshServer();
  await reloadSite();
  notify();
}
// Свой зал: данные, юридические данные, фото документа
export const myGymDetails = () => api("/api/gym/me", { token: token() });
export async function saveGymProfile(body) {
  await act("/api/gym/me/profile", { method: "PUT", body });
  await reloadSite(); // название, часы и вместимость — во всех разделах сразу
  notify();
}
export async function uploadDocument(file) {
  return act("/api/gym/me/document", { method: "POST", raw: file, token: token() });
}

// Окно входа: страница просит «сначала войдите», после входа выполняем отложенное действие.
// want — какая роль нужна ("client" | "gym" | null — любая); then — что сделать после входа;
// start — с чего начать: "login" (вход), "role" (регистрация), "gym" (регистрация зала); extra — например { placeId }.
let prompt = null;
export const loginPrompt = () => prompt;
export function askLogin(want = null, then = null, start = "role", extra = {}) {
  prompt = { want, then, start, ...extra };
  notify();
}
export function closeLogin(done) {
  const p = prompt;
  prompt = null;
  notify();
  if (done && p?.then && (!p.want || role() === p.want)) p.then();
}
// Действие, которому нужен аккаунт: вошли с нужной ролью — делаем сразу, иначе — окно входа
export function withLogin(want, action) {
  if (role() && (!want || role() === want)) return action();
  askLogin(want, action);
  return undefined;
}

// ---------- Кабинет зала: чьи брони показываем ----------

// Страница «Зал» говорит, какой зал открыт: на сервере грузим его брони (владельцу — все, иначе — пример
// «только просмотр»: коды настоящих броней скрыты, имён нет).
export function watchGym(gymId) {
  if (!IS_SERVER || srv.watched === gymId) return;
  srv.watched = gymId;
  srv.gymList = null;
  refreshServer();
}
export const isPreview = (gymId) => (IS_SERVER ? srv.watched !== gymId || srv.preview : !canManage(gymId));

// ---------- Чтение ----------
export function balance() {
  if (IS_SERVER) return srv.me?.balance ?? 0;
  return role() === "client" ? read(KEYS.balance, START_BALANCE) : 0;
}
export function tariff() {
  if (IS_SERVER) return srv.me?.tariff ?? "none";
  return read(KEYS.tariff, "none");
}

// Все брони (для подсчёта мест и списка у зала).
// Сервер: у открытого в кабинете зала — список с ценами, у остальных — только занятые места
// (зал, день, час, статус — без кодов, цен и клиентов).
export function bookings() {
  if (IS_SERVER) {
    const own = srv.gymList ? srv.watched : null;
    return [...(srv.gymList || []), ...srv.slots.filter((s) => s.gym_id !== own)];
  }
  return read(KEYS.bookings, []);
}

// Брони этого клиента
export function myBookings() {
  if (IS_SERVER) return srv.me?.bookings ?? [];
  return role() === "client" ? bookings().filter((b) => !b.is_synthetic) : [];
}

// Визиты с отметкой «Пришёл»
export function markedVisits() {
  if (IS_SERVER) {
    return (srv.gymList || []).filter((b) => b.status === "arrived")
      .map((b) => ({ code: b.code, gym_id: b.gym_id, price: b.price, share: gymShare(b.price), at: b.checked_in_at,
        is_synthetic: b.is_synthetic }));
  }
  return read(KEYS.visits, []);
}

// «Не пришёл» (неявка): бронь ещё «ожидает», а её час уже прошёл. Страница показывает этот статус сразу,
// а деньги (50% клиенту, docs/SPEC.md §2.1) начисляет сервер или, в демо, settleDemoNoShows.
export function statusOf(b, today, hour) {
  const hourIsOver = b.date < today || (b.date === today && b.hour < hour);
  return b.status === "pending" && hourIsOver ? "no_show" : b.status;
}

// Демо: неявки — вернуть клиенту 50% цены на баланс, один раз (на сервере считает бэкенд)
function settleDemoNoShows() {
  if (IS_SERVER) return;
  const { date, hour } = bishkekNow();
  const list = read(KEYS.bookings, []);
  let back = 0;
  for (const b of list) {
    if (statusOf(b, date, hour) === "no_show" && b.status === "pending") {
      b.status = "no_show";
      b.refund = noShowRefund(b.price);
      back += b.refund;
    }
  }
  if (!back) return;
  save(KEYS.bookings, list);
  save(KEYS.balance, read(KEYS.balance, START_BALANCE) + back);
  notify();
}

// Любая отмена, даже поздняя, освобождает место: такие брони не считаем в квоте и в графике зала
export const isCancelled = (b) => b.status === "cancelled" || b.status === "late_cancel";

export function peopleNow(gymId) {
  if (IS_SERVER) return srv.live[gymId] || null;
  return read(KEYS.people, {})[gymId] || null;
}

// Настройки зала: значения по умолчанию, поверх — то, что администратор сохранил (в базе или в браузере).
export function gymSettings(gym) {
  const saved = IS_SERVER ? srv.settings[gym.id] || {} : read(KEYS.settings, {})[gym.id] || {};
  return {
    price_min: saved.price_min ?? gym.price_min,
    price_max: saved.price_max ?? gym.price_max,
    max_our_per_hour: saved.max_our_per_hour ?? gym.max_our_per_hour,
    closed_hours: saved.closed_hours ?? gym.closed_hours ?? [],
  };
}

// ---------- Действия клиента (нужен вход клиента: страницы зовут их через withLogin) ----------
// Пополнение — только через платёж: «Перейти к оплате» → страница провайдера (сейчас тестовая, #/pay/<id>)
// → «оплачен» → баланс. Пакет (Старт, Актив, Премиум) — тоже платёж: с бонусом и сменой тарифа.
export function payments() {
  if (IS_SERVER) return srv.payments || [];
  return role() === "client" ? read(KEYS.payments, []) : [];
}

export async function createPayment({ amount, tariff, method }) {
  if (IS_SERVER) return act("/api/payments", { method: "POST", body: tariff ? { tariff, method } : { amount, method } });
  const q = quote({ amount, tariff, method });
  if (q.error) throw new Error(q.error);
  const list = read(KEYS.payments, []);
  const id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const p = { id, number: `FP-${String(list.length + 1).padStart(6, "0")}`, amount: q.amount, bonus: q.bonus,
    credit: q.credit, tariff: q.tariff, method, status: "created", provider: "test",
    created_at: new Date().toISOString(), paid_at: null, pay_url: `#/pay/${id}` };
  save(KEYS.payments, [p, ...list]);
  notify();
  return p;
}

export async function getPayment(id) {
  if (IS_SERVER) return api(`/api/payments/${encodeURIComponent(id)}`, { token: token() });
  const p = payments().find((x) => x.id === id);
  if (!p) throw Object.assign(new Error(t("payRule.notFound")), { status: 404 });
  return p;
}

// Кнопки «Оплатить» / «Отмена» тестовой страницы провайдера (result: "pay" | "cancel")
export async function finishTestPayment(id, result) {
  if (IS_SERVER) return act(`/api/payments/${encodeURIComponent(id)}/test-confirm`, { method: "POST", body: { result } });
  const list = read(KEYS.payments, []);
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) throw new Error(t("payRule.notFound"));
  const { payment, credit } = settle(list[i], result);
  list[i] = payment;
  save(KEYS.payments, list);
  if (credit) {
    save(KEYS.balance, balance() + credit);
    if (payment.tariff) save(KEYS.tariff, payment.tariff);
  }
  notify();
  return payment;
}

// Без оплаты можно только вернуться на «Без тарифа»; пакет — через createPayment
export async function chooseTariff(id) {
  if (IS_SERVER) {
    await act("/api/me/tariff", { method: "POST", body: { tariff: id } });
    return;
  }
  if (id !== "none") throw new Error(t("payRule.packageByPay"));
  save(KEYS.tariff, id);
  notify();
}

// Бронь: деньги списываются сразу, при отмене возвращаются. Возвращает сохранённую бронь
// (на сервере код брони выдаёт бэкенд).
export async function book(booking) {
  const b = { ...booking, status: "pending", created_at: new Date().toISOString() };
  if (IS_SERVER) {
    // expected_price: сервер проверит, что цена не изменилась, пока клиент выбирал
    return act("/api/bookings", { method: "POST",
      body: { gym_id: booking.gym_id, date: booking.date, hour: booking.hour, expected_price: booking.price } });
  }
  save(KEYS.balance, balance() - booking.price);
  save(KEYS.bookings, [...bookings(), b]);
  notify();
  return b;
}

// Отмена (§2.1 п.5). minutesLeft — минут до начала часа брони (страница считает по часам Бишкека).
// За 60 минут и раньше — вернём всю цену («отменена»), позже — половину («поздняя отмена»).
// Возвращает { refund, late } или null, если отменить нельзя.
export async function cancel(code, minutesLeft) {
  if (minutesLeft <= 0) return null;
  if (IS_SERVER) {
    const r = await act(`/api/bookings/${encodeURIComponent(code)}/cancel`, { method: "POST" });
    return { refund: r.refund, late: r.late };
  }
  const list = bookings();
  const b = list.find((x) => x.code === code);
  if (!b || b.status !== "pending") return null;
  const terms = cancelTerms(b.price, minutesLeft);
  b.status = terms.late ? "late_cancel" : "cancelled";
  b.refund = terms.refund;
  b.cancelled_at = new Date().toISOString();
  save(KEYS.bookings, list);
  save(KEYS.balance, balance() + terms.refund);
  notify();
  return terms;
}

// ---------- Действия зала (только владелец своего зала) ----------
// «Пришёл»: бронь закрыта, зал получает цена × (1 − комиссия).
export async function checkIn(code, gymId) {
  if (IS_SERVER) return act(`/api/admin/gyms/${gymId}/checkin`, { method: "POST", body: { code } });
  const list = bookings();
  const b = list.find((x) => x.code === code);
  if (!b || b.status !== "pending") return null;
  b.status = "arrived";
  b.checked_in_at = new Date().toISOString();
  save(KEYS.bookings, list);
  const visit = { code, gym_id: b.gym_id, price: b.price, share: gymShare(b.price), at: b.checked_in_at };
  save(KEYS.visits, [...markedVisits(), visit]);
  notify();
  return visit;
}

export async function setPeopleNow(gymId, n) {
  if (IS_SERVER) {
    await act(`/api/admin/gyms/${gymId}/people`, { method: "POST", body: { n } });
    return;
  }
  const all = read(KEYS.people, {});
  all[gymId] = { n, updated_at: new Date().toISOString() };
  save(KEYS.people, all);
  notify();
}

export async function saveGymSettings(gymId, settings) {
  if (IS_SERVER) {
    await act(`/api/admin/gyms/${gymId}/settings`, { method: "PUT", body: settings });
    return;
  }
  const all = read(KEYS.settings, {});
  all[gymId] = settings;
  save(KEYS.settings, all);
  notify();
}

export async function resetGymSettings(gymId) {
  if (IS_SERVER) {
    await act(`/api/admin/gyms/${gymId}/settings/reset`, { method: "POST" });
    return;
  }
  const all = read(KEYS.settings, {});
  delete all[gymId];
  save(KEYS.settings, all);
  notify();
}

// Сервер: выплаты зала — прошлые недели и отчёт CSV недели (их считает бэкенд)
export async function payoutHistory(gymId) {
  return (await api(`/api/admin/gyms/${gymId}/payouts/history`, { token: token() })).weeks;
}
export async function downloadPayoutCsv(gymId, week) {
  const res = await api(`/api/admin/gyms/${gymId}/payouts.csv?week=${week}`, { token: token() });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await res.blob());
  link.download = `flexpass-vyplaty-${gymId}-${week}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// «Сбросить демо»: всё к началу (только этот браузер, только демо-режим).
export async function resetDemo() {
  Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
  notify();
}
