// Прогноз зала для графиков: лучшее время, доля «угадал», оценка дохода, пустые часы.
import { describe, it, expect } from "vitest";
import { bestTime, shareWithin10, tenOf, hundredOf, addDays, weekdayIndex, dayPreds } from "./forecast.js";
import { revenueOutlook } from "./revenue.js";
import { HOURS } from "./config.js";

const preds = (byHour) => HOURS.map((h) => byHour[h] ?? 0.6);

describe("bestTime", () => {
  it("берёт самый длинный свободный отрезок, а не один самый пустой час", () => {
    const p = preds({ 7: 0.1, 10: 0.25, 11: 0.2, 12: 0.22, 13: 0.28 });
    expect(bestTime(p, HOURS)).toMatchObject({ from: 10, to: 14 });
  });
  it("пропускает прошедшие часы", () => {
    const p = preds({ 10: 0.2, 11: 0.2, 15: 0.25 });
    expect(bestTime(p, HOURS, (h) => h <= 12)).toMatchObject({ from: 15, to: 16 });
  });
  it("нет свободных часов — 2 часа подряд с самой низкой загрузкой", () => {
    const p = preds({ 14: 0.4, 15: 0.42 });
    expect(bestTime(p, HOURS)).toMatchObject({ from: 14, to: 16 });
  });
});

describe("точность простыми словами", () => {
  it("«из 10» округляет вниз, чтобы не преувеличить", () => {
    expect(tenOf(0.911)).toBe(9);
    expect(tenOf(0.807)).toBe(8);
    expect(tenOf(0.853)).toBe(8);
    expect(hundredOf(0.853)).toBe(85);
  });
  it("«угадал» — ошибка меньше 10 п.п.", () => {
    expect(shareWithin10([0.5, 0.5, 0.5], [0.55, 0.61, null])).toEqual({ hit: 1, total: 2 });
  });
});

describe("дни", () => {
  it("addDays и день недели с понедельника", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekdayIndex("2026-12-14")).toBe(0); // понедельник
    expect(weekdayIndex("2026-12-20")).toBe(6); // воскресенье
  });
  it("после 7 дней прогноза — оценка «типичная неделя»", () => {
    const site = { forecast: { gyms: { g1: { "2026-12-14": { load_pred: preds({}) } } } } };
    const estimate = { typical_week: { g1: { 1: preds({ 7: 0.11 }) } } };
    expect(dayPreds(site, estimate, { id: "g1" }, "2026-12-14").kind).toBe("ai");
    const est = dayPreds(site, estimate, { id: "g1" }, "2026-12-22"); // вторник
    expect(est.kind).toBe("estimate");
    expect(est.preds[0]).toBe(0.11);
  });
});

describe("revenueOutlook", () => {
  it("меньше 2 недель — оценки нет", () => {
    expect(revenueOutlook([{ from: "2026-12-07", share: 100 }])).toBeNull();
  });
  it("среднее последних 4 недель и диапазон от худшей до лучшей", () => {
    const weeks = [50, 100, 200, 300, 400].map((share, i) => ({ from: `w${i}`, share }));
    const o = revenueOutlook(weeks);
    expect(o.weeks).toHaveLength(4);
    expect(o.week).toEqual({ avg: 250, min: 100, max: 400 });
    expect(o.year.max).toBe(400 * 52);
  });
});
