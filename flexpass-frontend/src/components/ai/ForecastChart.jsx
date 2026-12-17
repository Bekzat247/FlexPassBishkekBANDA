// Линейный график по часам: прогноз AI, факт и (необязательно) простой метод «неделю назад» (пунктир),
// под ним — подпись цветов. Нужен в «Проверка: прогноз и факт» и в проверке на открытых данных.
//   id — id холста; timestamps — «2026-12-08 07:00»…; pred, actual, baselineWeek (может не быть) — значения по часам;
//   dayHour — у какого часа подписать день на оси X («07» или «12»); y — настройки оси Y
import { Chart } from "react-chartjs-2";
import { applyChartTheme } from "../../lib/chartTheme.js";
import { COLORS } from "../../lib/format.js";
import { useTheme } from "../../hooks/useTheme.js";
import { t } from "../../i18n/index.js";

export default function ForecastChart({ id, timestamps, pred, actual, baselineWeek, dayHour, y }) {
  const theme = useTheme();
  applyChartTheme(); // цвета темы — до того, как график создан

  const data = {
    labels: timestamps.map((s) => t("ai.chart.hourLabel", { date: `${s.slice(8, 10)}.${s.slice(5, 7)}`, h: s.slice(11, 13) })),
    datasets: [
      { label: t("ai.chart.pred"), data: pred, borderColor: COLORS.accent, pointRadius: 0, borderWidth: 2.5, order: 0 },
      { label: t("ai.chart.actual"), data: actual, borderColor: COLORS.text, pointRadius: 0, borderWidth: 1.5, order: 1 },
      ...(baselineWeek ? [{ label: t("ai.chart.weekAgo"), data: baselineWeek, borderColor: COLORS.muted, pointRadius: 0, borderWidth: 1.2,
        borderDash: [5, 4], order: 2 }] : []),
    ],
  };
  // Подпись дня на оси X: «08.12» у часа dayHour, у остальных часов — пусто
  const dayTick = (_v, i) => {
    const s = timestamps[i];
    return s.slice(11, 13) === dayHour ? `${s.slice(8, 10)}.${s.slice(5, 7)}` : null;
  };
  const options = {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: "index", intersect: false },
    plugins: { legend: { display: false } },
    scales: {
      // на оси только дни, полное время — во всплывающей подсказке
      x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 0, callback: dayTick } },
      y,
    },
  };

  return (
    <>
      {/* key={theme}: тема сменилась — график создаётся заново с новыми цветами */}
      <div className="chart-box tall"><Chart key={theme} id={id} type="line" data={data} options={options} /></div>
      <div className="legend">
        <span><i className="sw-accent" />{t("ai.chart.legendPred")}</span>
        <span><i className="sw-text" />{t("ai.chart.legendActual")}</span>
        {baselineWeek && <span><i className="sw-muted" />{t("ai.chart.legendWeekAgo")}</span>}
      </div>
    </>
  );
}
