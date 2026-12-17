// Одно число в ряду .kpis: подпись, значение, пояснение мелким шрифтом.
//   lime — значение цветом акцента (главное число ряда)
export default function Kpi({ label, value, sub, lime = false }) {
  return (
    <div className="kpi">
      <div className="label">{label}</div>
      <div className={lime ? "value lime" : "value"}>{value}</div>
      <div className="muted small">{sub}</div>
    </div>
  );
}
