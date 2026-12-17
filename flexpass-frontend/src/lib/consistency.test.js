// Один зал — одни данные на всех страницах (шаг 35): «Залы», окно зала, карта и кабинет берут зал
// из одного списка (data/gyms.json или /api/site) — здесь проверяем, что карта ничего не меняет по дороге,
// а у каждого зала-примера есть перевод названия на три языка. Сервер проверяет то же в test_consistency.py.
import { describe, it, expect } from "vitest";
import gymsFile from "../../public/data/gyms.json";
import ru from "../i18n/ru.json";
import ky from "../i18n/ky.json";
import en from "../i18n/en.json";
import { mapItems } from "../components/map/mapLogic.js";
import { categoryOf, CATEGORIES, DISTRICTS } from "./config.js";

const gyms = gymsFile.gyms;

describe("один зал — одни данные", () => {
  it("на карте у примера те же название, район, координаты и категория, что в «Залах»", () => {
    const items = mapItems(gyms, []);
    expect(items).toHaveLength(gyms.length);
    for (const g of gyms) {
      const x = items.find((i) => i.id === g.id);
      expect(x.kind).toBe("example");
      expect([x.name, x.district, x.lat, x.lon]).toEqual([g.name, g.district, g.lat, g.lon]);
      expect(x.category).toBe(categoryOf(g));
      expect(Object.keys(CATEGORIES)).toContain(x.category);
    }
  });

  it("у примеров понятные данные: район из списка, цены и часы в порядке", () => {
    for (const g of gyms) {
      expect(DISTRICTS).toContain(g.district);
      expect(g.price_min).toBeLessThan(g.price_max);
      expect(g.open_hour).toBeLessThan(g.close_hour);
      expect(g.max_our_per_hour).toBeLessThanOrEqual(g.capacity);
    }
  });

  it("название каждого примера есть в словаре на трёх языках («Пример / Мисал / Example»)", () => {
    const ruNames = Object.values(ru.exampleGym);
    for (const g of gyms) expect(ruNames).toContain(g.name);
    for (const key of Object.keys(ru.exampleGym)) {
      expect(ky.exampleGym[key]).toMatch(/^Мисал: /);
      expect(en.exampleGym[key]).toMatch(/^Example: /);
    }
  });
});
