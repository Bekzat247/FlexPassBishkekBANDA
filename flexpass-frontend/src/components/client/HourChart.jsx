// График в окне зала: столбики — загрузка по часам (цвет по уровню), линия — цена.
// Прошедшие часы приглушены, текущий обведён. Клик по открытому часу выбирает его.
import { Chart } from "react-chartjs-2";
import { applyChartTheme } from "../../lib/chartTheme.js";
import { useTheme } from "../../hooks/useTheme.js";
import { COLORS, loadLevel } from "../../lib/format.js";
import { t } from "../../i18n/index.js";

export default function HourChart({ page, slots, onPick }) {
  const theme = useTheme();
  applyChartTheme(); // цвета текущей темы — до создания графика

  const isNow = (x) => x.day === page.site.today && x.hour === page.clock.hour;
  const past = (x) => x.reason === "past";
  const barColor = (x) => COLORS[loadLevel(x.L)] + (past(x) ? "40" : ""); // прошедшие — приглушённые

  const data = {
    labels: slots.map((x) => String(x.hour)),
    datasets: [
      { type: "line", label: t("client.chart.price"), data: slots.map((x) => x.price), yAxisID: "yPrice", order: 0,
        borderColor: COLORS.accent, borderWidth: 2.5, tension: 0.3, spanGaps: true,
        pointBackgroundColor: slots.map((x) => (past(x) ? COLORS.muted : COLORS.accent)), pointRadius: 3 },
      { label: t("client.chart.load"), data: slots.map((x) => Math.round(x.L * 100)), yAxisID: "yLoad", order: 1,
        backgroundColor: slots.map(barColor), borderRadius: 6,
        borderColor: slots.map((x) => (isNow(x) ? COLORS.text : "rgba(0,0,0,0)")), borderWidth: 2 },
    ],
  };
  const options = {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: "index", intersect: false },
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { display: false } },
      yLoad: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } },
      yPrice: { position: "right", beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { callback: (v) => `${v}` } },
    },
    onClick: (_e, els) => {
      const x = els.length && slots[els[0].index];
      if (x && x.open) onPick(x.hour);
    },
  };
  // key={theme}: новая тема — график создаётся заново с её цветами
  return <Chart key={theme} id="mChart" type="bar" data={data} options={options} />;
}
