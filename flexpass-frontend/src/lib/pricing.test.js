// Проверки формулы цены и правила отмены (раньше — pricing.test.html). Запуск: npm test
import { describe, expect, test } from "vitest";
import { visitPrice, gymShare, isClosed, closeReason, currentLoad, cancelTerms, keptPrice, noShowRefund } from "./pricing.js";

const settings = { price_min: 150, price_max: 400, max_our_per_hour: 3, closed_hours: [19] };

describe("Цена визита по загрузке (docs/SPEC.md §3, price_min 150, price_max 400)", () => {
  test.each([
    [0.20, 150],
    [0.45, 220],
    [0.70, 330],
    [0.90, 400],
    [0.97, null], // зал почти полный — продажа закрыта
  ])("загрузка %f → %s сом", (L, want) => {
    expect(visitPrice({}, L, settings)).toBe(want);
  });
});

describe("Комиссия, закрытые часы, квота, «сейчас в зале»", () => {
  const gym = { capacity: 40 };
  const now = new Date("2026-12-15T14:30:00+06:00");
  const forecast = Array(16).fill(0.25);

  test("Зал получает с 330 сом (комиссия 20%)", () => expect(gymShare(330)).toBe(264));
  test("Час 19 закрыт залом", () => expect(closeReason(0.5, 19, settings)).toBe("gym"));
  test("Квота 3 места, уже 3 брони", () => expect(closeReason(0.5, 14, settings, 3)).toBe("quota"));
  test("Квота 3 места, 2 брони — открыто", () => expect(isClosed(0.5, 14, settings, 2)).toBe(false));
  test("Загрузка 96% — зал полный", () => expect(closeReason(0.96, 14, settings)).toBe("full"));
  test("«Сейчас в зале 30» 15 мин назад → L = 30/40", () => {
    expect(currentLoad(gym, 14, forecast, { n: 30, updated_at: "2026-12-15T14:15:00+06:00" }, now).L).toBe(0.75);
  });
  test("Отметка 90 мин назад → снова прогноз AI", () => {
    expect(currentLoad(gym, 14, forecast, { n: 30, updated_at: "2026-12-15T13:00:00+06:00" }, now).source).toBe("ai");
  });
  test("Часы администратора спешат на 2 мин → данные зала, 0 мин назад", () => {
    expect(currentLoad(gym, 14, forecast, { n: 30, updated_at: "2026-12-15T14:32:00+06:00" }, now).minutesAgo).toBe(0);
  });
});

describe("Отмена брони (docs/SPEC.md §2.1 п.5): цена 380 сом", () => {
  test("За 3 часа → вернётся 100%", () => expect(cancelTerms(380, 180)).toEqual({ refund: 380, late: false }));
  test("Ровно за 60 мин → ещё бесплатно", () => expect(cancelTerms(380, 60)).toEqual({ refund: 380, late: false }));
  test("За 59 мин → 50%, поздняя отмена", () => expect(cancelTerms(380, 59)).toEqual({ refund: 190, late: true }));
  test("За 1 мин → 50%, поздняя отмена", () => expect(cancelTerms(380, 1)).toEqual({ refund: 190, late: true }));
  test("Час начался → отменить нельзя", () => expect(cancelTerms(380, 0)).toBeNull());
  test("Цена 375, поздняя → вернётся 188", () => expect(cancelTerms(375, 30)).toEqual({ refund: 188, late: true }));
  test("Цена 375: вернулось + в расчёт = цена", () => expect(188 + keptPrice(375, "late_cancel", 188)).toBe(375));
  test("Поздняя отмена: в расчёт 190", () => expect(keptPrice(380, "late_cancel", 190)).toBe(190));
  test("…из них залу 152 (комиссия 20%)", () => expect(gymShare(keptPrice(380, "late_cancel", 190))).toBe(152));
  test("Неявка: вернётся 50% — 190", () => expect(noShowRefund(380)).toBe(190));
  test("Неявка: в расчёт 190, залу 152", () => {
    expect(keptPrice(380, "no_show")).toBe(190);
    expect(gymShare(keptPrice(380, "no_show"))).toBe(152);
  });
  test("Неявка, цена 375: вернулось 188 + в расчёт 187 = цена", () => expect(noShowRefund(375) + keptPrice(375, "no_show")).toBe(375));
  test("Пришёл: в расчёт 380", () => expect(keptPrice(380, "arrived")).toBe(380));
  test("Бесплатная отмена: залу 0", () => expect(keptPrice(380, "cancelled", 380)).toBe(0));
  test("Ожидает: залу пока 0", () => expect(keptPrice(380, "pending")).toBe(0));
});
