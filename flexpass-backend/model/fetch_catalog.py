"""Каталог мест для спорта в Бишкеке из OpenStreetMap → data/catalog.json.

Сейчас берём три категории (решение команды 16.12): фитнес (тренажёрные залы и фитнес-студии,
кроссфит, растяжка), йога, пилатес. Танцевальные студии и спортклубы (единоборства, бассейны,
спорткомплексы) скрипт тоже распознаёт, но пока не включает: их можно добавить в INCLUDE позже.
Берём только то, что есть в самой OSM: название, адрес, телефон, сайт, часы работы, координаты.
Цифр о местах здесь нет: ни загрузки, ни цен. Эти места не подключены к FlexPass,
и данные о них мы не выдумываем. Места без названия в каталог не попадают.
Данные OSM: © OpenStreetMap contributors, лицензия ODbL (подпись — на карте сайта).

Запуск:  python model/fetch_catalog.py [--list]   (дальше: python backend/manage.py seed)
Ручное место: добавьте его в backend/data/places_manual.json → python model/fetch_catalog.py --offline → seed.
"""
import hashlib
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime

from common import APP_DIR, BISHKEK_TZ, SITE_DATA_DIR

BBOX = (42.79, 74.46, 42.94, 74.72)   # юг, запад, север, восток — примерно город Бишкек
SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"]
MANUAL_FILE = APP_DIR / "backend" / "data" / "places_manual.json"   # места со слов самих мест
# Публичные серверы Overpass часто перегружены — пробуем несколько по очереди
MIRRORS = SERVERS + ["https://overpass.kumi.systems/api/interpreter",
                     "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]

CATEGORIES = {  # код: подпись по-русски (переводы — в словарях сайта)
    "fitness": "Фитнес: зал и студия",
    "yoga": "Йога",
    "pilates": "Пилатес",
    "dance": "Танцы",
    "sport_club": "Спортклуб: единоборства, бассейн, спорткомплекс",
}
INCLUDE = {"fitness", "yoga", "pilates"}  # что сейчас показываем на сайте

SPORT_RE = ("fitness|yoga|pilates|crossfit|aerobics|dance|stretching|boxing|kickboxing|martial_arts|karate|"
            "judo|taekwondo|mma|wrestling|aikido|sambo|kurash|swimming|climbing|gymnastics")
NAME_RE = ("[Йй]ога|ЙОГА|[Yy]oga|YOGA|[Пп]илатес|ПИЛАТЕС|[Pp]ilates|PILATES|[Фф]итнес|ФИТНЕС|[Ff]itness|FITNESS|"
           "[Сс]третч|[Ss]tretch|[Сс]портзал|[Тт]ренаж|[Gg]ym|GYM|[Сс]портклуб|[Сс]порт клуб|[Сс]портивный клуб|"
           "[Ss]ports? [Cc]lub|[Бб]окс|БОКС|[Bb]oxing|[Ее]диноборств|[Бб]ассейн|[Тт]анцев|[Тт]анцы|[Dd]ance")
# «танц» без начала слова ловит «станция» — поэтому в OSM ищем «танцев», «танцы», а в Python — \bтанц

# Что не берём
EXCLUDE_LEISURE = {"fitness_station", "pitch", "park", "playground", "track", "stadium", "garden", "schoolyard"}
ALLOWED_AMENITY = {"dojo", "dancing_school", "gym"}       # остальное (школа, автомойка, кафе) — не место для занятий
OTHER_PRIMARY = ("shop", "office", "craft", "tourism", "healthcare")  # магазин, офис, гостиница, клиника
PRIVATE_ACCESS = {"private", "no"}
JUNK_NAME = re.compile(r"воркаут|workout|площадк|турник", re.I)
NOT_FOR_VISITS = re.compile(  # школы и училища, бани и бильярд, футбольные базы, станции и улицы — не для разовых визитов
    r"\b(школ|училищ|мектеб|лицей|гимнази|образовательн|сдюсш|дюсш|детск)|бильярд|billiard|\bбан[яи]\b|саун|sauna|"
    r"конюш|paraglid|парапл|стадион|^(фк|fc|утб)\b|станци|(көчөсү|переулок|улица|проспект)$", re.I)
OTHER_SPORTS = {"soccer", "football", "futsal", "basketball", "volleyball", "beachvolleyball", "handball", "tennis",
                "table_tennis", "billiards", "equestrian", "horse_racing", "shooting", "golf", "bowling", "chess",
                "motor", "karting", "athletics", "running", "ice_hockey", "american_football", "baseball", "cycling"}
GENERIC_NAME = re.compile(r"^(спортзал|спортивный зал|тренаж[её]рный зал|фитнес|gym|бассейн|открытый бассейн|"
                          r"бассейн открытый|спорт клуб|спортклуб|танцевальный зал)$", re.I)

# Категория по названию — главный признак, потом по тегам
NAME_RULES = [
    ("pilates", re.compile(r"пилатес|pilates", re.I)),
    ("yoga", re.compile(r"йог|yoga", re.I)),
    ("dance", re.compile(r"\bтанц|dance|дэнс|хореограф|бальн|ballroom", re.I)),
    ("sport_club", re.compile(r"бокс|box|единоборств|карат[еэ]|karate|киокушин|kyokushin|джиу|джитсу|jiu|дзюдо|judo|"
                              r"самбо|sambo|борьб|борц|wrestl|грэпплинг|grappl|тхэквондо|taekwondo|кураш|mma|fight|"
                              r"бассейн|pool|аква|aqua|плаван|swim|скалодром|climb|спортклуб|спорт клуб|"
                              r"спортивный клуб|sports? club|спорткомплекс|спортивный комплекс|дюсш|гимнастик|"
                              r"gymnastic", re.I)),
    ("fitness", re.compile(r"фитнес|fitness|gym|спортзал|тренаж|кроссфит|crossfit|атлет|athlet|wellness|велнес|"
                           r"студи|studio|стретч|stretch|растяжк|барре|barre|iron|strong|стронг|power|пауэр|"
                           r"качалк|бодибилд|body|health club", re.I)),
]
FITNESS_SPORTS = {"fitness", "crossfit", "aerobics"}
CLUB_SPORTS = {"boxing", "kickboxing", "martial_arts", "karate", "judo", "taekwondo", "mma", "wrestling",
               "aikido", "sambo", "kurash", "swimming", "climbing", "gymnastics"}


def query() -> list[dict]:
    s, w, n, e = BBOX
    b = f"({s},{w},{n},{e})"
    q = f"""[out:json][timeout:120];
(
  nwr["leisure"~"^(fitness_centre|sports_centre|sports_hall|dance)$"]{b};
  nwr["amenity"~"^(dojo|dancing_school|gym)$"]{b};
  nwr["club"="sport"]{b};
  nwr["sport"~"{SPORT_RE}"]{b};
  nwr["name"~"{NAME_RE}"]{b};
);
out center tags;"""
    data = urllib.parse.urlencode({"data": q}).encode()
    for _ in range(2):
        for url in MIRRORS:
            body = b""
            try:
                req = urllib.request.Request(url, data=data, headers={"User-Agent": "FlexPass-hackathon-demo/1.0"})
                body = urllib.request.urlopen(req, timeout=150).read()
                return json.loads(body)["elements"]
            except Exception as err:  # сервер занят или вернул не JSON — пробуем следующий
                hint = body[:120].decode("utf-8", "replace").replace("\n", " ") if body else ""
                print(f"  {url}: {str(err)[:80]} {hint}")
                time.sleep(5)
    sys.exit("ОШИБКА: OpenStreetMap (Overpass API) не ответил. Проверьте интернет и запустите позже.\n"
             "Места не выдумываем — без ответа OSM каталог не обновится.")


def name_of(tags: dict) -> str | None:
    for key in ("name", "name:ru", "name:ky", "name:en", "brand"):
        if tags.get(key, "").strip():
            return " ".join(tags[key].split())
    return None


def address_of(tags: dict) -> str | None:
    street, house = tags.get("addr:street"), tags.get("addr:housenumber")
    if street and house:
        return f"{street}, {house}"
    return street or tags.get("addr:full") or None


def sports_of(tags: dict) -> list[str]:
    return [x.strip() for x in tags.get("sport", "").split(";") if x.strip()]


def category_of(name: str, tags: dict) -> str:
    for code, rule in NAME_RULES:
        if rule.search(name):
            return code
    sport = set(sports_of(tags))
    leisure, amenity = tags.get("leisure"), tags.get("amenity")
    if "pilates" in sport:
        return "pilates"
    if "yoga" in sport and not sport & FITNESS_SPORTS:
        return "yoga"
    if leisure == "dance" or amenity == "dancing_school" or "dance" in sport:
        return "dance"
    if sport & CLUB_SPORTS and not sport & FITNESS_SPORTS:
        return "sport_club"
    if sport & FITNESS_SPORTS or "stretching" in sport or leisure == "fitness_centre" or amenity == "gym":
        return "fitness"
    return "sport_club"  # спорткомплекс, спортивный зал-холл, додзё, club=sport


def why_excluded(tags: dict, name: str | None) -> str | None:
    if tags.get("leisure") in EXCLUDE_LEISURE:
        return "улица_площадка"
    if tags.get("amenity") and tags["amenity"] not in ALLOWED_AMENITY:
        return "не_место_для_занятий"
    if any(tags.get(k) for k in OTHER_PRIMARY) and tags.get("leisure") not in {"fitness_centre", "sports_centre", "dance"}:
        return "магазин_офис_клиника"
    if tags.get("access") in PRIVATE_ACCESS:
        return "закрытый_доступ"
    if not name:
        return "без_названия"
    if JUNK_NAME.search(name):
        return "улица_площадка"
    if NOT_FOR_VISITS.search(name):
        return "не_для_разовых_визитов"
    sports = set(sports_of(tags))
    if sports and sports <= OTHER_SPORTS:
        return "другой_вид_спорта"
    has_contact = any(tags.get(k) for k in ("addr:street", "addr:full", "phone", "contact:phone", "website",
                                            "contact:website", "contact:instagram"))
    if GENERIC_NAME.match(norm(name)) and not has_contact:
        return "общее_название_без_адреса"
    return None


def norm(name: str) -> str:
    s = name.lower().replace("ё", "е")
    s = re.sub(r"[«»\"'`.,!?()\-–—:;/|&+]+", " ", s)
    return " ".join(s.split())


def distance_m(a, b) -> float:
    """Расстояние между двумя точками (lat, lon) в метрах."""
    dlat = math.radians(b[0] - a[0])
    dlon = math.radians(b[1] - a[1]) * math.cos(math.radians(a[0]))
    return 6371000 * math.hypot(dlat, dlon)


def is_duplicate(place: dict, kept: list[dict]) -> bool:
    """Одно и то же место: то же название рядом (до 300 м), одно название внутри другого (до 150 м)
    или общее слово «спортзал» в 60 м от другого места."""
    n = norm(place["name"])
    for k in kept:
        d = distance_m((place["lat"], place["lon"]), (k["lat"], k["lon"]))
        kn = norm(k["name"])
        if d < 300 and n == kn:
            return True
        if d < 150 and len(n) >= 5 and len(kn) >= 5 and (n in kn or kn in n):
            return True
        if d < 60 and GENERIC_NAME.match(n):
            return True
    return False


def fetch_osm() -> tuple[list[dict], dict]:
    """Места из OpenStreetMap и отчёт: сколько нашли и почему исключили."""
    elements = query()
    order = {"node": 0, "way": 1, "relation": 2}
    elements.sort(key=lambda el: (-len(el.get("tags", {})), order.get(el["type"], 3), el["id"]))  # богатые данные — первыми
    places, skipped, dups = [], {}, 0
    for el in elements:
        tags = el.get("tags", {})
        name = name_of(tags)
        reason = why_excluded(tags, name)
        if reason:
            skipped[reason] = skipped.get(reason, 0) + 1
            continue
        lat, lon = el.get("lat", el.get("center", {}).get("lat")), el.get("lon", el.get("center", {}).get("lon"))
        if lat is None:
            continue
        place = {
            "id": f"osm-{el['type'][0]}{el['id']}",
            "osm": f"{el['type']}/{el['id']}",
            "name": name,
            "category": category_of(name, tags),
            "sports": sports_of(tags),
            "address": address_of(tags),
            "phone": tags.get("phone") or tags.get("contact:phone"),
            "website": tags.get("website") or tags.get("contact:website"),
            "instagram": tags.get("contact:instagram"),
            "opening_hours": tags.get("opening_hours"),
            "lat": round(lat, 5), "lon": round(lon, 5),
            "source": "osm",
        }
        if place["category"] not in INCLUDE:
            skipped["пока_не_берём_" + place["category"]] = skipped.get("пока_не_берём_" + place["category"], 0) + 1
            continue
        if is_duplicate(place, places):
            dups += 1
            continue
        places.append(place)
    return places, {"found": len(elements), "excluded": skipped, "duplicates": dups}


def manual_places(osm: list[dict]) -> list[dict]:
    """Места, которые команда добавила вручную со слов самого места (backend/data/places_manual.json).
    Обязательно: название, категория, адрес, координаты и source_url — сайт или Instagram самого места
    (не 2GIS и не Google Карты: их данные копировать нельзя)."""
    path = MANUAL_FILE
    if not path.exists():
        return []
    out = []
    for i, m in enumerate(json.loads(path.read_text(encoding="utf-8")), start=1):
        where = f"{path.name}, место №{i}"
        name = " ".join(str(m.get("name") or "").split())
        if not name or m.get("category") not in INCLUDE:
            sys.exit(f"ОШИБКА: {where}: нужны name и category ({', '.join(sorted(INCLUDE))}).")
        url = str(m.get("source_url") or "")
        if not url.startswith(("https://", "http://")) or re.search(r"2gis|google\.|goo\.gl", url, re.I):
            sys.exit(f"ОШИБКА: {where}: source_url — сайт или Instagram самого места (не 2GIS и не Google Карты).")
        try:
            lat, lon = float(m["lat"]), float(m["lon"])
        except (KeyError, TypeError, ValueError):
            sys.exit(f"ОШИБКА: {where}: нужны координаты lat и lon.")
        s, w, n, e = BBOX
        if not (s <= lat <= n and w <= lon <= e):
            sys.exit(f"ОШИБКА: {where}: координаты не в Бишкеке.")
        place = {
            "id": "manual-" + hashlib.sha1(f"{norm(name)}|{lat:.4f}|{lon:.4f}".encode()).hexdigest()[:10],
            "osm": None, "name": name, "category": m["category"], "sports": [m["category"]],
            "address": m.get("address") or None, "phone": m.get("phone") or None, "website": m.get("website") or None,
            "instagram": m.get("instagram") or None, "opening_hours": m.get("opening_hours") or None,
            "lat": round(lat, 5), "lon": round(lon, 5), "source": "manual", "source_url": url,
        }
        if is_duplicate(place, osm + out):
            print(f"  {where}: «{name}» уже есть в каталоге рядом — пропускаем")
            continue
        out.append(place)
    return out


def main():
    """Без флагов — заново из OSM. --offline — места OSM из прошлого catalog.json (без интернета),
    чтобы добавить ручные места из places_manual.json. --list — показать список."""
    path = SITE_DATA_DIR / "catalog.json"
    if "--offline" in sys.argv:
        old = json.loads(path.read_text(encoding="utf-8"))
        osm = [p for p in old["places"] if p["source"] == "osm"]
        report, fetched = {k: old["counts"][k] for k in ("found", "excluded", "duplicates")}, old["fetched_at"]
    else:
        osm, report = fetch_osm()
        fetched = datetime.now(BISHKEK_TZ).isoformat(timespec="seconds")
    manual = manual_places(osm)
    places = osm + manual
    places.sort(key=lambda p: (list(CATEGORIES).index(p["category"]), norm(p["name"])))
    by_cat = {c: sum(p["category"] == c for p in places) for c in CATEGORIES if c in INCLUDE}
    out = {
        "source": "OpenStreetMap (Overpass API) + места со слов самих мест (places_manual.json)",
        "license": "ODbL — © OpenStreetMap contributors",
        "license_url": "https://www.openstreetmap.org/copyright",
        "note": "Реальные места: фитнес, йога, пилатес. Название, адрес, контакты и часы — как в OSM "
                "или как сказало само место (source_url). Загрузки и цен нет: места не подключены к FlexPass. "
                "Места без названия не включены.",
        "fetched_at": fetched,
        "bbox": BBOX,
        "categories": {c: CATEGORIES[c] for c in CATEGORIES if c in INCLUDE},
        "counts": {**report, "osm": len(osm), "manual": len(manual), "places": len(places), "by_category": by_cat},
        "places": places,
    }
    SITE_DATA_DIR.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{path}: найдено в OSM {report['found']}, исключено {report['excluded']}, дублей {report['duplicates']}; "
          f"в каталоге {len(places)} (OSM {len(osm)}, вручную {len(manual)})")
    print("По категориям:", by_cat)
    if "--list" in sys.argv:
        for p in places:
            extra = ", ".join(x for x in (p["address"], ";".join(p["sports"])) if x)
            print(f"  {p['category']:<10} {p['name']}  [{p['osm'] or p['source_url']}]  {extra}")


if __name__ == "__main__":
    main()
