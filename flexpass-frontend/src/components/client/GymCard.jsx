// Карточка зала в списке: кольцо загрузки (откуда цифра), цена сейчас, подсказка «Дешевле в …», кнопка брони.
// Ночью зал закрыт — показываем ближайший час, который можно купить.
import LoadRing from "../LoadRing.jsx";
import * as store from "../../lib/store.js";
import { CLASS_NAMES, TYPE_NAMES, districtName } from "../../lib/config.js";
import { som, hh, loadLevel, loadText, workHours } from "../../lib/format.js";
import { t } from "../../i18n/index.js";
import { EXAMPLE_NOTE } from "../map/MapCard.jsx";

// Зал работает: загрузка и цена на текущий час
function NowBody({ page, gym, now, nextOpen, nextText, range }) {
  const hint = now.open ? page.cheaperSoon(gym, now) : null;
  return (
    <>
      <div className={`load-line lvl-text ${loadLevel(now.L)}`}>{t("client.card.now", { load: loadText(now.L) })}</div>
      {now.open ? (
        <>
          <div>
            <div className="price-now">{som(now.price)}</div>
            <div className="muted small">{t("client.card.priceNow", { range })}</div>
          </div>
          <div className="row" style={{ flexWrap: "wrap" }}>
            {now.almostFull && <span className="badge red">{t("client.card.almostFull")}</span>}
            {hint && <span className="pill lime tiny">{t("client.card.cheaper", { time: hh(hint.hour), price: som(hint.price) })}</span>}
          </div>
        </>
      ) : (
        <>
          <div className="price-closed">{nextOpen ? t("client.card.fullNext", { time: nextText }) : t("client.card.full")}</div>
          <div className="muted small">{t("client.card.range", { range })}</div>
        </>
      )}
    </>
  );
}

// Ночью: «Сейчас закрыто» и цена ближайшего часа, который можно купить
function NightBody({ page, gym, nextOpen, range }) {
  return (
    <>
      <div className="load-line muted">{t("client.card.closedNow", { hours: workHours(gym) })}</div>
      {nextOpen && (
        <div>
          <div className="price-now soon">{som(nextOpen.price)}</div>
          <div className="muted small">{t("client.card.nextAt", { day: page.dayWord(nextOpen.day), time: hh(nextOpen.hour), range })}</div>
        </div>
      )}
    </>
  );
}

export default function GymCard({ page, gym, onOpen }) {
  const { site, clock } = page;
  const s = store.gymSettings(gym);
  const range = t("unit.som", { n: `${s.price_min}–${s.price_max}` });
  const ups = page.upcomingSlots(gym);
  // Ближайший час, который можно купить (кроме текущего)
  const nextOpen = ups.find((x) => x.open && !(x.day === site.today && x.hour === clock.hour));
  const nextText = !nextOpen ? "" : nextOpen.day === site.today ? hh(nextOpen.hour) : t("client.card.tomorrowAt", { time: hh(nextOpen.hour) });

  let L, src, body;
  if (page.isOpenNow()) {
    const now = page.slot(gym, site.today, clock.hour);
    L = now.L;
    src = now.source === "gym" ? t("client.card.srcGym", { min: now.minutesAgo }) : t("client.aiForecast");
    body = <NowBody page={page} gym={gym} now={now} nextOpen={nextOpen} nextText={nextText} range={range} />;
  } else {
    const next = nextOpen || ups[0];
    L = next ? next.L : 0;
    src = next ? t("client.card.srcAiAt", { time: hh(next.hour) }) : t("client.aiForecast");
    body = <NightBody page={page} gym={gym} nextOpen={nextOpen} range={range} />;
  }

  return (
    <article className="card gym-card">
      <div className="gym-top">
        <div>
          <h3>{gym.name}</h3>
          {gym.is_demo && <span className="badge sample">{t(EXAMPLE_NOTE)}</span>}
          <div className="muted small">{districtName(gym.district)} · {TYPE_NAMES[gym.type]} · {CLASS_NAMES[gym.class]}</div>
        </div>
        <div className="ring-box"><LoadRing L={L} /><div className="src">{src}</div></div>
      </div>
      {body}
      <button className="btn block" data-open={gym.id} onClick={() => onOpen(gym.id)}>{t("client.book")}</button>
    </article>
  );
}
