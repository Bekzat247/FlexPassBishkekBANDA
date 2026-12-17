// Билет: QR и код брони — показать на ресепшене. Открывается после брони и по кнопке «QR» в «Мои визиты».
// В QR — текст «FP-XXXX|gym_id|YYYY-MM-DD|hour»: администратор может ввести и просто код.
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import Modal from "../Modal.jsx";
import * as store from "../../lib/store.js";
import { som, hh, shortDate } from "../../lib/format.js";
import { districtName } from "../../lib/config.js";
import { t } from "../../i18n/index.js";

function Ticket({ page, b, onClose }) {
  const gym = page.gymById(b.gym_id);
  const qrText = `${b.code}|${b.gym_id}|${b.date}|${b.hour}`;
  const canvasRef = useRef(null);
  const [qrOk, setQrOk] = useState(true);

  // Рисуем QR на canvas; не получилось — прячем рамку, остаётся код
  useEffect(() => {
    QRCode.toCanvas(canvasRef.current, qrText, { width: 220, margin: 0 })
      .then(() => setQrOk(true), () => setQrOk(false));
  }, [qrText]);

  return (
    <>
      <div className="modal-head">
        <h3>{t("client.ticket.title")}</h3>
        <button className="close" data-close="ticketModal" aria-label={t("client.close")} onClick={onClose}>×</button>
      </div>
      <div className="qr-box" id="tQrBox" hidden={!qrOk}><canvas id="tQr" ref={canvasRef} width="220" height="220" /></div>
      <div className="code" id="tCode">{b.code}</div>
      <div className="show">{t("client.ticket.show")}</div>
      <p className="muted small" style={{ marginBottom: 12 }}>{t("client.ticket.adminNote")}</p>
      <div className="ticket-info" id="tInfo">
        <div><span className="muted">{t("client.ticket.gym")}</span><b>{gym ? `${gym.name} · ${districtName(gym.district)}` : b.gym_id}</b></div>
        <div><span className="muted">{t("client.ticket.time")}</span><b>{page.dayWord(b.date)} {shortDate(b.date)}, {hh(b.hour)}–{hh(b.hour + 1)}</b></div>
        <div>
          <span className="muted">{t("client.ticket.price")}</span>
          <b>{som(b.price)} <span className="muted small">{t("client.ticket.fixed")}</span></b>
        </div>
      </div>
      <p className="muted small" style={{ marginTop: 8 }}>{t("client.ticket.inQr")} <code id="tQrText">{qrText}</code></p>
      <button className="btn big" data-close="ticketModal" onClick={onClose}>{t("client.ticket.done")}</button>
    </>
  );
}

// booking — бронь, для которой показать билет, или null — окно закрыто
export default function TicketModal({ page, booking, onClose }) {
  return (
    <Modal open={Boolean(booking)} onClose={onClose} className="modal ticket" id="ticketModal">
      <Ticket page={page} b={booking} onClose={onClose} />
    </Modal>
  );
}
