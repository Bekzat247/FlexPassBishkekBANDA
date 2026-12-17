// «Мои визиты»: правило отмены, брони (новые сверху), статус, QR и «Отменить» до начала часа брони.
// «Не пришёл» не хранится, а вычисляется (store.statusOf): бронь ещё «ожидает», а её час уже прошёл.
import * as store from "../../lib/store.js";
import { som, hh, shortDate } from "../../lib/format.js";
import { t } from "../../i18n/index.js";
import { STATUS, cancelRule, visitNote } from "./logic.js";

function Visit({ page, b, onQr, onCancel }) {
  const gym = page.gymById(b.gym_id);
  const status = store.statusOf(b, page.site.today, page.clock.hour);
  const [labelKey, color] = STATUS[status];
  // «Отменить» есть до начала часа брони; сколько вернётся — в пометке и в окне подтверждения
  const left = page.minutesUntil(b);
  const canCancel = status === "pending" && left > 0;
  const note = visitNote(b, status, left);
  return (
    <div className="card visit">
      <div>
        <b className="num">{b.code}</b> · {gym ? gym.name : b.gym_id}
        <div className="muted small num">
          {page.dayWord(b.date)} {shortDate(b.date)}, {hh(b.hour)} · {t("client.visits.bookedPrice", { price: som(b.price) })}
        </div>
        {note && <div className="muted small">{note}</div>}
      </div>
      <div className="actions">
        <span className={`badge ${color}`}>{t(labelKey)}</span>
        {status === "pending" && <button className="btn ghost small" data-qr={b.code} onClick={() => onQr(b)}>QR</button>}
        {canCancel && <button className="btn ghost small" data-cancel={b.code} onClick={() => onCancel(b.code)}>{t("client.visits.cancel")}</button>}
      </div>
    </div>
  );
}

export default function Visits({ page, onQr, onCancel }) {
  if (store.role() !== "client") {
    return (
      <section className="section">
        <h2>{t("client.visits.title")}</h2>
        <p className="section-note">{cancelRule()}</p>
        <div className="card">
          <p>{t("client.visits.guest")}</p>
          <button className="btn" onClick={() => store.askLogin("client", null, "login")}>{t("client.visits.loginOrSignUp")}</button>
        </div>
      </section>
    );
  }
  const list = store.myBookings().slice().reverse();
  return (
    <section className="section">
      <h2>{t("client.visits.title")}</h2>
      <p className="section-note" id="visitsNote">{cancelRule()}</p>
      <div id="visits" className="stack">
        {list.length
          ? list.map((b) => <Visit key={b.code} page={page} b={b} onQr={onQr} onCancel={onCancel} />)
          : <p className="muted">{t("client.visits.empty")}</p>}
      </div>
    </section>
  );
}
