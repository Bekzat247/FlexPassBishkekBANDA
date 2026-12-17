// Точки карты: место из каталога — без цифр; пример — отдельный вид; подключённое место — один раз, как зал.
import { describe, it, expect } from "vitest";
import { mapItems, filterList, sortList, countByCategory, instagramOf, CENTER } from "./mapLogic.js";

const places = [
  { id: "osm-n1", name: "Alpha Gym", category: "fitness", address: "ул. Токтогула, 1", lat: 42.8766, lon: 74.604, source: "osm", gym_id: null },
  { id: "osm-n2", name: "Yoga Room", category: "yoga", address: null, lat: 42.88, lon: 74.61, source: "osm", gym_id: "gx" },
];
const gyms = [
  { id: "g1", name: "Пример: фитнес-зал", type: "gym", is_demo: true, district: "Джал", lat: 42.84, lon: 74.58, status: "approved" },
  { id: "gx", name: "Yoga Room", type: "yoga", is_demo: false, place_id: "osm-n2", lat: 42.88, lon: 74.61, status: "approved" },
  { id: "gp", name: "Новый зал", type: "gym", is_demo: false, lat: 42.9, lon: 74.6, status: "pending" },
];

describe("карта", () => {
  const items = mapItems(gyms, places);
  it("пример, подключённый зал и место — каждый один раз; зал на проверке не виден", () => {
    expect(items.map((x) => `${x.kind}:${x.id}`).sort()).toEqual(["example:g1", "gym:gx", "place:osm-n1"]);
  });
  it("у места из каталога нет цифр", () => {
    const place = items.find((x) => x.kind === "place");
    for (const key of ["load", "price", "price_min", "price_max", "capacity"]) expect(place).not.toHaveProperty(key);
  });
  it("фильтр по категории и поиск, счётчики", () => {
    expect(filterList(items, { category: "yoga", query: "" }).map((x) => x.id)).toEqual(["gx"]);
    expect(filterList(items, { category: "", query: "токтогула" }).map((x) => x.id)).toEqual(["osm-n1"]);
    expect(countByCategory(items)).toEqual({ fitness: 2, yoga: 1 });
  });
  it("сортировка: ближе к центру и по названию", () => {
    expect(sortList(items, "near", CENTER)[0].id).toBe("osm-n1");
    expect(sortList(items, "name", CENTER).map((x) => x.id)).toEqual(["g1", "osm-n1", "gx"]);   // ru: кириллица раньше латиницы
  });
  it("Instagram из OSM: имя или ссылка", () => {
    expect(instagramOf("@studio")).toEqual({ url: "https://www.instagram.com/studio/", label: "@studio" });
    expect(instagramOf("https://instagram.com/x").url).toBe("https://instagram.com/x");
  });
});
