// Пополнение баланса (шаг 31): правила суммы, пакеты с бонусом и способы оплаты — одни для формы
// и для демо-режима. Сервер проверяет то же самое сам (backend/app/payments.py).
// Данных карты здесь нет и не будет: карту вводят только на странице банка.
import { TARIFFS } from "./config.js";
import { num, t } from "../i18n/index.js";

export const TOP_UP_MIN = 100;
export const TOP_UP_MAX = 50000;
export const QUICK_AMOUNTS = [500, 1000, 2000, 5000];
const method = (id) => ({ get name() { return t(`method.${id}`); }, get note() { return t(`method.${id}Note`); } });
export const METHODS = { card: method("card"), wallet: method("wallet") };
export const STATUS_NAMES = new Proxy({}, { get: (_, k) => (typeof k === "string" ? t(`payStatus.${k}`) : undefined) });

// Пакеты — платные тарифы: Старт, Актив, Премиум
export const PACKAGES = TARIFFS.filter((t) => t.pay > 0);
export const bonusOf = (t) => Math.round(t.pay * t.bonus);

// Что уйдёт на оплату: { amount, bonus, credit, tariff } или { error } — текст для человека
export function quote({ amount, tariff, method }) {
  if (!METHODS[method]) return { error: t("payRule.method") };
  if (tariff) {
    const pkg = PACKAGES.find((x) => x.id === tariff);
    if (!pkg) return { error: t("payRule.package") };
    return { amount: pkg.pay, bonus: bonusOf(pkg), credit: pkg.pay + bonusOf(pkg), tariff: pkg.id };
  }
  if (!Number.isInteger(amount) || amount < TOP_UP_MIN || amount > TOP_UP_MAX) {
    return { error: t("payRule.amount", { min: num(TOP_UP_MIN), max: num(TOP_UP_MAX) }) };
  }
  return { amount, bonus: 0, credit: amount, tariff: null };
}

// Итог тестовой страницы провайдера (как вебхук банка): только из «ждёт оплаты»;
// повтор того же итога ничего не меняет. Возвращает { payment, credit } — сколько добавить на баланс.
export function settle(payment, result) {
  const status = { pay: "paid", cancel: "cancelled" }[result];
  if (!status) throw new Error(t("payRule.result"));
  if (payment.status === status) return { payment, credit: 0 };
  if (payment.status !== "created") throw new Error(t("payRule.final"));
  const now = new Date().toISOString();
  const done = { ...payment, status, paid_at: status === "paid" ? now : null };
  return { payment: done, credit: status === "paid" ? payment.amount + payment.bonus : 0 };
}
