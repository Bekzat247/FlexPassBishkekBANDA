// «Сейчас в зале N»: администратор отмечает число людей кнопками −5 −1 +1 +5.
// Отметка свежая (не старше FRESH_MINUTES) — клиенты видят её и цену по ней, иначе — прогноз AI.
//   predNow — прогноз AI на текущий час (0…1); canManage — это зал того, кто вошёл (иначе только просмотр).
import { useEffect, useState } from "react";
import { HOURS, FRESH_MINUTES } from "../../lib/config.js";
import * as store from "../../lib/store.js";
import { pct } from "../../lib/format.js";
import { t, tp } from "../../i18n/index.js";
import LoadRing from "../LoadRing.jsx";
import { timeHM } from "./logic.js";
import ManageCta from "./ManageCta.jsx";

const DELTAS = [[-5, "−5"], [-1, "−1"], [1, "+1"], [5, "+5"]];

export default function PeopleNow({ gym, clock, predNow, canManage }) {
  const [error, setError] = useState("");
  // Ошибку показываем до следующего обновления страницы (раз в 30 секунд), потом снова обычный текст
  useEffect(() => setError(""), [clock]);

  const p = store.peopleNow(gym.id);

  async function change(delta) {
    if (!canManage) return;
    const now = store.peopleNow(gym.id);
    const start = now ? now.n : Math.round(predNow * gym.capacity); // первый раз — от прогноза
    try {
      await store.setPeopleNow(gym.id, Math.max(0, Math.min(gym.capacity, start + delta)));
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  let info;
  if (!p) {
    info = HOURS.includes(clock.hour)
      ? <span className="muted">{t("admin.people.notYet", { p: pct(predNow) })}</span>
      : <span className="muted">{t("admin.people.closed")}</span>;
  } else {
    const minutes = Math.max(0, Math.floor((clock.now - new Date(p.updated_at)) / 60000)); // как в pricing.js
    const fresh = minutes <= FRESH_MINUTES;
    info = (
      <>
        <span className="muted">{t("admin.people.updated", { min: minutes, time: timeHM(p.updated_at) })}</span><br />
        {fresh
          ? <span className="ok">{t("admin.people.fresh")}</span>
          : <span className="warn">{t("admin.people.stale", { min: FRESH_MINUTES })}</span>}
      </>
    );
  }

  return (
    <div className="card kpi people">
      <div className="label">{t("admin.people.label")}</div>
      <div className="people-top">
        <div id="peopleRing"><LoadRing L={p ? p.n / gym.capacity : predNow} size={76} /></div>
        <div>
          <div className="value" id="peopleN">{p ? p.n : "—"}</div>
          <div className="muted small" id="peopleCap">{tp("admin.people.capacity", gym.capacity)}</div>
        </div>
      </div>
      {canManage ? (
        <div className="people-btns">
          {DELTAS.map(([delta, text]) => (
            <button key={delta} className="btn ghost" data-delta={delta} onClick={() => change(delta)}>{text}</button>
          ))}
        </div>
      ) : <ManageCta />}
      <div id="peopleInfo" className="small">{error ? <span className="warn">{error}</span> : info}</div>
    </div>
  );
}
