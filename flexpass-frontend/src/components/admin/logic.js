// Расчёты страницы «Зал» без React: статусы броней, код брони, деньги, выплаты за неделю, отчёт CSV.
import { PRICING, LATE_CANCEL_REFUND } from "../../lib/config.js";
import { gymShare, keptPrice } from "../../lib/pricing.js";
import { bishkekNow } from "../../lib/data.js";
import * as store from "../../lib/store.js";
import { hh } from "../../lib/format.js";
import { t, locale } from "../../i18n/index.js";

// Статус брони → [ключ подписи, цвет значка]; подпись — t(STATUS[s][0])
export const STATUS = {
  pending: ["admin.status.pending", "yellow"], arrived: ["admin.status.arrived", "green"], cancelled: ["admin.status.cancelled", "grey"],
  late_cancel: ["admin.status.late_cancel", "grey"], no_show: ["admin.status.no_show", "red"],
};
// Сколько процентов цены остаётся у сервиса при поздней отмене: 1 − 0.5 = «50%»
export const LATE_KEPT = `${Math.round((1 - LATE_CANCEL_REFUND) * 100)}%`;
// Комиссия сервиса в процентах: 0.20 → 20 (round: 0.15 * 100 в JS = 15.000000000000002)
export const COMMISSION = Math.round(PRICING.commission * 100);

// «14:05» по времени Бишкека
export const timeHM = (iso) => new Date(iso).toLocaleTimeString(locale(), { timeZone: "Asia/Bishkek", hour: "2-digit", minute: "2-digit" });

export const sum = (list, key) => list.reduce((s, v) => s + v[key], 0);

// «fp-7kq2», «7KQ2» или вся строка из QR → «FP-7KQ2»
export function normalizeCode(raw) {
  const c = raw.trim().toUpperCase().split("|")[0].replace(/^FP-?/, "");
  return `FP-${c}`;
}

// ---------- Деньги ----------

// Неявки и поздние отмены (§2.1 п.5): у сервиса остаётся часть цены (половина — клиенту на баланс),
// и она делится как за визит.
// statusOf(b) — статус брони с учётом «не пришёл».
function keptVisits(gymId, statusOf) {
  return store.bookings().filter((b) => b.gym_id === gymId)
    .map((b) => ({ b, status: statusOf(b) }))
    .filter((x) => x.status === "no_show" || x.status === "late_cancel")
    .map(({ b, status }) => {
      const kept = keptPrice(b.price, status, b.refund);
      return { code: b.code, price: kept, share: gymShare(kept), date: b.date, status, is_synthetic: Boolean(b.is_synthetic) };
    });
}

// Всё, за что зал получает деньги: визиты «Пришёл» + неявки и поздние отмены. У каждого есть date, price, share.
export function moneyVisits(gymId, statusOf) {
  const marked = store.markedVisits().filter((v) => v.gym_id === gymId)
    .map((v) => ({ ...v, date: bishkekNow(new Date(v.at)).date }));
  return [...marked, ...keptVisits(gymId, statusOf)];
}

// «, из них неявки: 1, поздние отмены: 1»
export function extraText(list) {
  const n = (s) => list.filter((v) => v.status === s).length;
  const parts = [n("no_show") && t("admin.extra.noShows", { n: n("no_show") }),
    n("late_cancel") && t("admin.extra.lateCancels", { n: n("late_cancel") })].filter(Boolean);
  return parts.length ? t("admin.extra.ofWhich", { list: parts.join(", ") }) : "";
}

// ---------- Выплаты: раз в неделю по отчёту ----------

export const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const mondayOf = (iso) => addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));

// Визиты наших клиентов за неделю (пн–вс), в которую входит «сегодня»: «пришёл», «не пришёл», «поздняя отмена».
// price — цена брони, kept — сколько из неё идёт в расчёт (у поздней отмены — удержанная часть).
const PAYOUT_STATUSES = ["arrived", "no_show", "late_cancel"];
export function payoutWeek(gymId, today, statusOf) {
  const from = mondayOf(today);
  const to = addDays(from, 6);
  const rows = store.bookings()
    .filter((b) => b.gym_id === gymId && b.date >= from && b.date <= to)
    .map((b) => ({ b, status: statusOf(b) }))
    .filter((x) => PAYOUT_STATUSES.includes(x.status))
    .sort((x, y) => x.b.date.localeCompare(y.b.date) || x.b.hour - y.b.hour)
    .map(({ b, status }) => {
      const kept = keptPrice(b.price, status, b.refund);
      return {
        code: b.code, date: b.date, hour: b.hour, price: b.price, kept, key: status,
        share: gymShare(kept), fee: kept - gymShare(kept), synthetic: Boolean(b.is_synthetic),
      };
    });
  const total = (key) => rows.reduce((s, r) => s + r[key], 0);
  return { from, to, rows, price: total("price"), kept: total("kept"), share: total("share"), fee: total("fee") };
}

// Отчёт в CSV: разделитель «;» и BOM в начале — так Excel с русскими настройками откроет файл без кракозябр.
// Формат выгрузки — как у сервера (services.payout_csv): колонки и статусы по-русски на любом языке сайта.
const CSV_STATUS = { arrived: "пришёл", no_show: "не пришёл", late_cancel: "поздняя отмена" };
export function downloadCsv(w, gymId) {
  const lines = [
    ["код", "дата", "час", "цена брони", "статус", "в расчёт", "залу", "комиссия"],
    ...w.rows.map((r) => [r.code, r.date, hh(r.hour), r.price, CSV_STATUS[r.key], r.kept, r.share, r.fee]),
    ["итого", "", "", w.price, "", w.kept, w.share, w.fee],
  ];
  const csv = "﻿" + lines.map((line) => line.join(";")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = `flexpass-vyplaty-${gymId}-${w.from}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// ---------- Цены и места ----------

// Текст ошибки (на языке сайта) или null, если настройки правильные
export function validateSettings(s) {
  if (!(s.price_min > 0)) return t("admin.settings.errMin");
  if (!(s.price_max >= s.price_min)) return t("admin.settings.errMax");
  if (!Number.isInteger(s.max_our_per_hour) || s.max_our_per_hour < 0) return t("admin.settings.errQuota");
  return null;
}
