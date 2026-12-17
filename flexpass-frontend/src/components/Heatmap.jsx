// Тепловая карта «дни × часы» по прогнозу AI: цвет по уровню и число (% загрузки) в клетке.
//   days, hours — подписи строк и столбцов; predsOf(day) — загрузка 0…1 на часы hours;
//   closedHours — часы, закрытые залом (серые); marked — Set клеток «день|час», которые обвести;
//   mini — компактный вид (в окне зала); id — id самой сетки (для тестов); style — отступы обёртки.
import { t } from "../i18n/index.js";
import { Fragment } from "react";
import { hh, loadLevel, pct, shortDate, weekday } from "../lib/format.js";

export default function Heatmap({ id, style, days, hours, predsOf, closedHours = [], closedText, marked = new Set(), mini = false }) {
  return (
    <div className="heatmap-wrap" style={style}>
      <div className={`heatmap${mini ? " mini" : ""}`} id={id}>
        <div />
        {hours.map((h) => <div key={h} className="hm-h">{h}</div>)}
        {days.map((day) => {
          const preds = predsOf(day);
          return (
            <Fragment key={day}>
              <div className="hm-d">{weekday(day)} {day.slice(8, 10)}</div>
              {hours.map((h, i) => {
                const L = preds[i];
                const closed = closedHours.includes(h);
                const cls = ["hm-c", closed ? "closed" : loadLevel(L), marked.has(`${day}|${h}`) ? "best" : ""].join(" ");
                const title = `${weekday(day)} ${shortDate(day)}, ${hh(h)}: ${pct(L)}${closed ? ` · ${closedText || t("heatmap.closed")}` : ""}`;
                return <div key={h} className={cls} title={title}>{Math.round(L * 100)}</div>;
              })}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
