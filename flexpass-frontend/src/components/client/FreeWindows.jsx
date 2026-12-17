// «Самые свободные окна недели» (вкладка «Залы»): до 5 окон по 2 часа подряд, не больше одного на зал и на день.
// Всё по прогнозу AI. «Выбрать» открывает окно зала на этом дне и часе (бронь — только сегодня и завтра).
import { som, hh, shortDate, weekday, loadLevel, loadText } from "../../lib/format.js";
import { districtName } from "../../lib/config.js";
import { t } from "../../i18n/index.js";

export default function FreeWindows({ page, onOpen }) {
  const windows = page.freeWindows(page.weekDays());
  return (
    <section className="card" id="freeWindows">
      <div className="section-head"><h2>{t("client.windows.title")}</h2><span className="pill lime tiny">{t("client.aiForecast")}</span></div>
      <p className="muted small">{t("client.windows.lead")}</p>
      <ol className="best-list" id="statsWindows">
        {windows.length ? windows.map((x) => (
          <li key={`${x.gym.id}|${x.day}`}>
            <span>
              <b>{weekday(x.day)} {shortDate(x.day)}, {hh(x.hour)}–{hh(x.hour + 2)}</b> · {x.gym.name}<br />
              <span className="muted small">{districtName(x.gym.district)} · {t("client.windows.from", { price: som(x.price) })} ·</span>{" "}
              <span className={`lvl-text ${loadLevel(x.L)} small`}>≈ {loadText(x.L)}</span>
            </span>
            {page.canBook(x.day)
              ? <button className="btn ghost small" data-open={x.gym.id} data-open-day={x.day} data-open-hour={x.hour}
                  onClick={() => onOpen(x.gym.id, x.day, x.hour)}>{t("client.pick")}</button>
              : <span className="muted small">{t("client.windows.opensDayBefore")}</span>}
          </li>
        )) : <li className="muted">{t("client.windows.empty")}</li>}
      </ol>
    </section>
  );
}
