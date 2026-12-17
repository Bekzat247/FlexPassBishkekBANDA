// Брони на сегодня и завтра + отметка «Пришёл» по коду брони (или кнопкой в строке).
//   statusOf(b) — статус с учётом «не пришёл»; canManage — это зал того, кто вошёл.
// Владелец видит клиента как «Айбек Т.»; в примере «только просмотр» коды броней скрыты.
import { useRef, useState } from "react";
import * as store from "../../lib/store.js";
import { som, hh, shortDate } from "../../lib/format.js";
import { STATUS, COMMISSION, normalizeCode } from "./logic.js";
import ManageCta from "./ManageCta.jsx";
import { t } from "../../i18n/index.js";

export default function Bookings({ site, gym, statusOf, canManage }) {
  const inputRef = useRef(null);       // поле «Код брони»
  const [msg, setMsg] = useState(null); // { text, cls } — ответ на «Пришёл»
  const say = (text, cls) => setMsg({ text, cls });

  const dayWord = (day) => (day === site.today ? t("admin.day.today") : day === site.tomorrow ? t("admin.day.tomorrow") : shortDate(day));

  async function checkIn(rawCode) {
    const code = normalizeCode(rawCode);
    if (!canManage) return;
    let b = store.bookings().find((x) => x.code === code);
    if (!b && store.IS_SERVER) { // бронь могли сделать только что — перечитываем сервер
      await store.refresh();
      b = store.bookings().find((x) => x.code === code);
    }
    if (!b) return say(t("admin.checkin.notFound", { code }), "warn");
    if (b.gym_id !== gym.id) {
      return say(t("admin.checkin.otherGym", { code, gym: site.gyms.find((g) => g.id === b.gym_id)?.name || b.gym_id }), "warn");
    }
    if (b.status === "arrived") return say(t("admin.checkin.already", { code }), "warn");
    if (store.isCancelled(b)) return say(t(b.status === "late_cancel" ? "admin.checkin.cancelledLate" : "admin.checkin.cancelled", { code }), "warn");
    if (statusOf(b) === "no_show") return say(t("admin.checkin.noShow", { code }), "warn");
    let visit;
    try {
      visit = await store.checkIn(code, gym.id);
    } catch (err) {
      return say(err.message, "warn");
    }
    inputRef.current.value = "";
    // Зал получает цену из брони (она зафиксирована в момент брони), минус комиссия
    say(t("admin.checkin.ok", { code, share: som(visit.share), price: som(visit.price), fee: COMMISSION }), "ok");
  }

  function submit(e) {
    e.preventDefault();
    checkIn(inputRef.current.value);
  }

  const list = store.bookings()
    .filter((b) => b.gym_id === gym.id && (b.date === site.today || b.date === site.tomorrow))
    .sort((a, b) => a.date.localeCompare(b.date) || a.hour - b.hour);

  return (
    <section className="card" id="secBookings">
      <h2>{t("admin.bookings.title")}</h2>
      <p className="muted small">{t("admin.bookings.hint")}</p>
      {canManage ? (
        <form id="checkinForm" className="row" style={{ margin: "8px 0" }} onSubmit={submit}>
          <input id="codeInput" ref={inputRef} placeholder={t("admin.bookings.placeholder")} autoComplete="off" aria-label={t("admin.bookings.codeAria")} />
          <button className="btn" type="submit">{t("admin.bookings.arrived")}</button>
        </form>
      ) : <ManageCta />}
      <div id="checkinMsg" className="small">{msg && <span className={msg.cls}>{msg.text}</span>}</div>
      <div id="bookingList">
        {list.length ? list.map((b) => {
          const status = statusOf(b);
          const [labelKey, color] = STATUS[status];
          return (
            <div className="booking-row" key={b.key || b.code}>
              <span><b>{b.code}</b>{b.client && <span className="muted small booking-client">{b.client}</span>}</span><span>{`${dayWord(b.date)} ${hh(b.hour)}`}</span><span>{som(b.price)}</span>
              <span><span className={`badge ${color}`}>{t(labelKey)}</span></span>
              {status === "pending" && canManage
                ? <button className="btn small" data-checkin={b.code} onClick={() => checkIn(b.code)}>{t("admin.bookings.arrived")}</button>
                : <span></span>}
            </div>
          );
        }) : <p className="muted small">{t("admin.bookings.empty")}</p>}
      </div>
    </section>
  );
}
