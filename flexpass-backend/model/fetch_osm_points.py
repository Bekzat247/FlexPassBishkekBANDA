"""Точки для обучения модели: координаты спортзалов Бишкека из OpenStreetMap → model/osm_points.json.

Берём ТОЛЬКО координаты: названия из OSM не сохраняем. Всё остальное (класс, вместимость, цены) —
смоделировано (seed = 42), загрузку делает generate_synthetic.py тем же генератором. Модель учится
на 8 синтетических залах и этих 50 точках. На сайте их нет: каталог настоящих мест — fetch_catalog.py.

Overpass API, теги leisure=fitness_centre и sport=fitness в прямоугольнике вокруг Бишкека.
Уличные тренажёры (leisure=fitness_station) и спортплощадки — не залы, их не берём.
Данные OSM: © OpenStreetMap contributors, лицензия ODbL.

Запуск:  python model/fetch_osm_points.py   (дальше: generate_synthetic.py → train.py)
"""
import json
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime

import numpy as np

from common import BISHKEK_TZ, MODEL_DIR, SEED
from fetch_catalog import BBOX, SERVERS, distance_m

NOT_GYMS = {"fitness_station", "pitch", "park", "playground", "track"}  # уличное, не зал
DUPLICATE_M = 30                      # точки ближе 30 м — один и тот же зал

# Месячный абонемент по классам (наш обзор цен Бишкека, docs/SPEC.md §5): обычные 1 500–3 300,
# средние 4 900–5 900, премиум выше (до 12 000, чтобы price_min не превышал 1 000)
CLASSES = {  # класс: (доля залов, месячный от, до, price_max, вместимость от, до)
    "standard": (0.6, 1500, 3300, 400, 25, 50),
    "advanced": (0.3, 4900, 5900, 600, 40, 70),
    "premium": (0.1, 6500, 12000, 1000, 60, 100),
}
STUDIO_CAPACITY = (12, 25)  # йога, танцы, единоборства


def query() -> list[dict]:
    s, w, n, e = BBOX
    q = f"""[out:json][timeout:90];
(
  nwr["leisure"="fitness_centre"]({s},{w},{n},{e});
  nwr["sport"="fitness"]({s},{w},{n},{e});
);
out center tags;"""
    data = urllib.parse.urlencode({"data": q}).encode()
    for attempt in range(3):
        for url in SERVERS:
            try:
                req = urllib.request.Request(url, data=data, headers={"User-Agent": "FlexPass-hackathon-demo/1.0"})
                return json.loads(urllib.request.urlopen(req, timeout=120).read())["elements"]
            except Exception as err:  # Overpass часто перегружен — пробуем ещё раз
                print(f"  {url}: {str(err)[:80]}")
                time.sleep(10)
    sys.exit("ОШИБКА: OpenStreetMap (Overpass API) не ответил. Проверьте интернет и запустите позже.\n"
             "Точки не выдумываем — без них карты не будет.")


def gym_type(sport: str) -> str:
    """Вид зала по тегу sport из OSM (если он есть), иначе тренажёрный."""
    if "swimming" in sport:
        return "gym_pool"
    if "yoga" in sport:
        return "yoga"
    if "dance" in sport:
        return "dance"
    if any(x in sport for x in ("boxing", "karate", "martial", "mma", "judo", "taekwondo")):
        return "boxing"
    return "gym"


def main():
    elements = query()
    points, outdoor = [], 0
    for el in sorted(elements, key=lambda x: (x["type"], x["id"])):
        tags = el.get("tags", {})
        if tags.get("leisure") in NOT_GYMS:
            outdoor += 1
            continue
        lat, lon = el.get("lat", el.get("center", {}).get("lat")), el.get("lon", el.get("center", {}).get("lon"))
        if lat is None or any(distance_m((lat, lon), (p["lat"], p["lon"])) < DUPLICATE_M for p in points):
            continue
        points.append({"osm_id": f"{el['type']}/{el['id']}", "lat": round(lat, 5), "lon": round(lon, 5),
                       "sport": tags.get("sport", "")})

    # Параметры залов — смоделированы
    rng = np.random.default_rng(SEED)
    names = list(CLASSES)
    shares = [CLASSES[c][0] for c in names]
    gyms = []
    for i, p in enumerate(points, start=1):
        cls = names[rng.choice(len(names), p=shares)]
        _, m_from, m_to, p_max, c_from, c_to = CLASSES[cls]
        typ = gym_type(p["sport"])
        monthly = int(round(rng.uniform(m_from, m_to), -2))
        cap_from, cap_to = STUDIO_CAPACITY if typ in ("yoga", "dance", "boxing") else (c_from, c_to)
        capacity = int(rng.integers(cap_from, cap_to + 1))
        gyms.append({
            "id": f"m{i}", "name": f"Точка карты №{i}", "osm_id": p["osm_id"], "lat": p["lat"], "lon": p["lon"],
            "class": cls, "type": typ, "capacity": capacity, "monthly_som": monthly,
            "price_min": max(200, int(round(monthly / 12, -1))),  # правило SPEC §5
            "price_max": p_max,
            "max_our_per_hour": max(2, round(capacity * 0.2)),
            "closed_hours": [],
        })

    out = {
        "source": "OpenStreetMap (Overpass API), © OpenStreetMap contributors, ODbL",
        "note": "Из OSM — только координаты. Названия не берём. Класс, вид (если нет тега sport), вместимость, "
                "цены — смоделированы (seed 42), загрузка — синтетика. Эти залы не наши партнёры.",
        "fetched_at": datetime.now(BISHKEK_TZ).replace(microsecond=0).isoformat(),
        "bbox": BBOX,
        "found": len(elements), "outdoor_excluded": outdoor, "count": len(gyms),
        "gyms": gyms,
    }
    with open(MODEL_DIR / "osm_points.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    by_class = {c: sum(g["class"] == c for g in gyms) for c in CLASSES}
    by_type = {t: sum(g["type"] == t for g in gyms) for t in sorted({g["type"] for g in gyms})}
    print(f"OSM: найдено {len(elements)}, уличных тренажёров и площадок {outdoor}, залов после дублей: {len(gyms)}")
    print(f"Классы: {by_class}; виды: {by_type}")
    print("Сохранено: model/osm_points.json (только координаты из OSM, остальное смоделировано)")


if __name__ == "__main__":
    main()
