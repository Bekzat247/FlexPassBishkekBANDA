import { describe, it, expect } from "vitest";
import { quote, settle, PACKAGES, TOP_UP_MIN, TOP_UP_MAX } from "./payments.js";

describe("пополнение", () => {
  it("сумма — целое число в пределах", () => {
    for (const bad of [TOP_UP_MIN - 1, TOP_UP_MAX + 1, 0, -5, 500.5, "500", null]) {
      expect(quote({ amount: bad, method: "card" }).error).toBeTruthy();
    }
    expect(quote({ amount: TOP_UP_MIN, method: "card" })).toEqual({ amount: 100, bonus: 0, credit: 100, tariff: null });
    expect(quote({ amount: 1000, method: "pigeon" }).error).toBeTruthy();
  });

  it("пакет даёт бонус, как на сервере", () => {
    expect(PACKAGES.map((t) => t.id)).toEqual(["start", "active", "premium"]);
    expect(quote({ tariff: "premium", method: "wallet" })).toEqual({ amount: 7000, bonus: 1050, credit: 8050, tariff: "premium" });
    expect(quote({ tariff: "none", method: "card" }).error).toBeTruthy();
  });

  it("баланс растёт только при «оплачен» и только один раз", () => {
    const p = { status: "created", amount: 1000, bonus: 0 };
    const first = settle(p, "pay");
    expect(first.credit).toBe(1000);
    expect(settle(first.payment, "pay").credit).toBe(0);           // повтор
    expect(() => settle(first.payment, "cancel")).toThrow();
    const cancelled = settle(p, "cancel");
    expect(cancelled.credit).toBe(0);
    expect(() => settle(cancelled.payment, "pay")).toThrow();
  });
});
