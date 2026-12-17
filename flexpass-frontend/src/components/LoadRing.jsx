// Кольцо загрузки (SVG): цвет по уровню, процент в центре. L — загрузка 0…1.
import { t } from "../i18n/index.js";
import { loadLevel, pct } from "../lib/format.js";

export default function LoadRing({ L, size = 72 }) {
  const v = Math.max(0, Math.min(1, L ?? 0));
  const r = 27, c = 2 * Math.PI * r;
  return (
    <svg className={`ring ${loadLevel(v)}`} viewBox="0 0 72 72" width={size} height={size} role="img" aria-label={t("level.aria", { p: pct(v) })}>
      <circle className="ring-bg" cx="36" cy="36" r={r} />
      <circle className="ring-fg" cx="36" cy="36" r={r} strokeDasharray={`${(v * c).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 36 36)" />
      <text x="36" y="41" textAnchor="middle">{pct(v)}</text>
    </svg>
  );
}
