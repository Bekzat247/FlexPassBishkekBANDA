// Расчёты для страницы «Карта»: только данные, без React и без DOM.
// На карте три вида точек:
//   place   — настоящее место из каталога (OpenStreetMap или со слов самого места): только факты, никаких цифр;
//   example — зал-пример: выдуманный, его цифры смоделированы (данные — из данных сайта, как во вкладке «Залы»);
//   gym     — подключённый зал (зарегистрировался и одобрен командой): его собственные цифры, бронь.
// Каталог загружает loadPlaces() из lib/data.js.
import { categoryOf } from "../../lib/config.js";

// labelKey — ключ словаря: «от центра Бишкека (площадь Ала-Тоо)»; текст — t(labelKey) при рисовании
export const CENTER = { lat: 42.8765, lon: 74.6038, labelKey: "map.origin.center" };
export const TOP_N = 20;            // сколько мест в списке, пока не нажали «Показать все»
export const MAX_ZOOM = 18;
// Сортировки: [значение, ключ словаря подписи] — «Ближе», «По названию»
export const SORTS = [["near", "map.sort.near"], ["name", "map.sort.name"]];

// Точки карты: залы FlexPass (примеры и подключённые) + места каталога.
// Место, которое подключилось, показываем один раз — как зал (с его данными из данных сайта).
export function mapItems(gyms, places) {
  const shown = gyms.filter((g) => g.lat != null && g.lon != null && (g.status ?? "approved") === "approved");
  const asGym = new Set(shown.map((g) => g.place_id).filter(Boolean));
  return [
    ...shown.map((g) => ({
      kind: g.is_demo ? "example" : "gym", id: g.id, name: g.name, category: categoryOf(g),
      address: g.address, district: g.district, lat: g.lat, lon: g.lon,
    })),
    ...places.filter((p) => !asGym.has(p.id)).map((p) => ({ ...p, kind: "place" })),
  ];
}

// Сколько точек в каждой категории — для пилюль фильтра
export function countByCategory(items) {
  const out = {};
  for (const x of items) out[x.category] = (out[x.category] || 0) + 1;
  return out;
}

// Расстояние по прямой, км (только для сортировки «Ближе» — на экран не выводим)
export function distanceKm(a, b) {
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLon = (b.lon - a.lon) * Math.PI / 180 * Math.cos(a.lat * Math.PI / 180);
  return 6371 * Math.hypot(dLat, dLon);
}

// Поиск по названию и адресу, фильтр по категории (фитнес / йога / пилатес)
export function filterList(items, { category, query }) {
  const q = query.trim().toLowerCase();
  return items.filter((x) => (!category || x.category === category)
    && (!q || x.name.toLowerCase().includes(q) || (x.address || "").toLowerCase().includes(q)));
}

// «Ближе» — от центра или от пользователя; «По названию» — по алфавиту
export function sortList(items, sort, origin) {
  const byName = (a, b) => a.name.localeCompare(b.name, "ru");
  const byNear = (a, b) => distanceKm(origin, a) - distanceKm(origin, b);
  return items.slice().sort(sort === "name" ? byName : byNear);
}

// Ссылки «Открыть на карте» — только ссылки, без запросов к чужим API
export const googleMapsUrl = (x) => `https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lon}`;
export const osmUrl = (x) => (x.osm ? `https://www.openstreetmap.org/${x.osm}`
  : `https://www.openstreetmap.org/?mlat=${x.lat}&mlon=${x.lon}#map=18/${x.lat}/${x.lon}`);

// Сайт и Instagram места (как в OSM): без http — добавляем, иначе ссылка не откроется
export function linkOf(value) {
  if (!value) return null;
  const url = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  const label = url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  return { url, label };
}
export function instagramOf(value) {
  if (!value) return null;
  if (/^https?:\/\//i.test(value) || value.includes("instagram.com")) return linkOf(value);
  const name = value.replace(/^@/, "");
  return { url: `https://www.instagram.com/${name}/`, label: `@${name}` };
}
// Телефон для ссылки tel: — только цифры и «+»; в OSM бывает несколько через «;»
export const phonesOf = (value) => (value ? value.split(";").map((p) => p.trim()).filter(Boolean) : []);
