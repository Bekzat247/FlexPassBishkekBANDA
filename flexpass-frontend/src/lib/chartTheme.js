// Chart.js 4 для всех графиков (через react-chartjs-2): регистрируем всё один раз
// и ставим цвета темы. Вызывать applyChartTheme() перед рисованием — после смены темы
// графики создаются заново (key={theme}) уже с новыми цветами.
import { Chart, registerables } from "chart.js";
import { COLORS } from "./format.js";

Chart.register(...registerables);

let fontHooked = false;
export function applyChartTheme() {
  const d = Chart.defaults;
  d.color = COLORS.muted;
  d.borderColor = COLORS.border;
  d.font.family = "Manrope, system-ui, sans-serif";
  d.font.size = 12;
  d.plugins.tooltip.backgroundColor = COLORS.surface2;
  d.plugins.tooltip.borderColor = COLORS.border;
  d.plugins.tooltip.borderWidth = 1;
  d.plugins.tooltip.titleColor = COLORS.text;
  d.plugins.tooltip.bodyColor = COLORS.text;
  // Шрифт может загрузиться позже графика — тогда перерисуем
  if (fontHooked) return;
  fontHooked = true;
  document.fonts?.ready.then(() => Object.values(Chart.instances).forEach((c) => c.update("none")));
}
