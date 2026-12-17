"""Симуляция 2000 УСЛОВНЫХ клиентов за 2 недели (docs/SCALE.md, часть D).

Это не пользователи и не данные: все параметры ниже — НАШИ ПРЕДПОЛОЖЕНИЯ, уточняем по интервью.
Вопрос: что меняет цена по загрузке по сравнению с одной фиксированной ценой — на тех же людях?

Залы — 50 залов со страницы «Карта» (точки из OpenStreetMap, параметры смоделированы).
Загрузка залов без нас — та же кривая по часам, что в синтетике (generate_synthetic.py), без шума и погоды;
к ней прибавляются визиты условных клиентов.
Клиенты 16–60 лет в трёх группах (студенты, работающие, 40–60 лет) — у групп своё удобное время,
бюджет и чувствительность к цене; у каждого клиента свой дом (район) и свои числа внутри группы.
Каждый день часть клиентов идёт на тренировку и выбирает зал и час с самым маленьким «штрафом»:
  штраф = цена × чувствительность к цене + 40 сом за км + 2 сом за 1% загрузки + 30 сом за час сдвига
  от удобного времени. Дороже бюджета, дальше гибкости, зал полный (95%) или наши места кончились — нельзя.
Два сценария на одних и тех же людях, днях и порядке:
  (1) фиксированная цена — как сегодня: разовое посещение по одной цене весь день
      (≈ максимальная цена зала, docs/SPEC.md §5);
  (2) наша цена по загрузке — формула как в js/pricing.js.
Для проверки ещё один: одна цена посередине между минимальной и максимальной.

Выход: model/simulation.json (README, раздел «Масштаб (симуляция)»; на сайте симуляции нет с шага 29).
Запуск:  python model/simulate_market.py   (нужен model/osm_points.json — fetch_osm_points.py)
"""
import json
from pathlib import Path

import numpy as np

from common import HOURS, SEED, SITE_DATA_DIR, load_map_gyms
from generate_synthetic import base_load, gym_factor

N_CLIENTS = 2000
DAYS = 14                  # 2 недели, первый день — понедельник
TRAIN_PROB = 3 / 7         # в среднем 3 тренировки в неделю
NEAREST = 5                # клиент смотрит 5 ближайших залов
KM_SOM, LOAD_SOM, SHIFT_SOM = 40, 2, 30   # во сколько сом клиент «ценит» 1 км, 1% загрузки, 1 час сдвига
# Группы условных клиентов 16–60 лет (docs/SCALE.md D). Всё — НАШИ ПРЕДПОЛОЖЕНИЯ, уточняем по интервью.
#   share  — доля клиентов; slots — удобное время (часы, доля внутри группы);
#   budget — сколько готов заплатить за визит, сом; price_weight — чувствительность к цене (0,5 — почти всё равно).
GROUPS = [
    {"name": "студенты 16–24", "share": 0.4, "ages": (16, 24),
     "slots": [(range(11, 17), 0.5), (range(18, 22), 0.5)],   # днём между парами и вечером
     "budget": (200, 450), "price_weight": (1.0, 1.5)},
    {"name": "работающие 25–40", "share": 0.4, "ages": (25, 40),
     "slots": [(range(7, 9), 0.35), (range(18, 22), 0.65)],   # утром до работы и вечером
     "budget": (300, 650), "price_weight": (0.5, 1.0)},
    {"name": "40–60 лет", "share": 0.2, "ages": (41, 60),
     "slots": [(range(7, 11), 0.5), (range(11, 17), 0.5)],    # утром и днём
     "budget": (250, 600), "price_weight": (0.7, 1.2)},
]
FLEX_MAX = 4               # на сколько часов готов сдвинуться: случайно 0…4
EMPTY_LOAD = 0.40          # «пустой час»: загрузка зала без нас ниже 40% (зелёный цвет на сайте)
DAY, PEAK = range(11, 18), range(18, 22)

# Формула цены и комиссия — как в js/config.js и js/pricing.js (docs/SPEC.md §3)
LOW, HIGH, CLOSE, ROUND, COMMISSION = 0.30, 0.85, 0.95, 10, 0.20


def dynamic_price(gym, load):
    """Наша цена по загрузке."""
    if load <= LOW:
        price = gym["price_min"]
    elif load >= HIGH:
        price = gym["price_max"]
    else:
        price = gym["price_min"] + (gym["price_max"] - gym["price_min"]) * (load - LOW) / (HIGH - LOW)
    return round(price / ROUND) * ROUND


def fixed_price(gym, load):
    """Как сегодня: разовое посещение, одна цена весь день (≈ price_max, docs/SPEC.md §5)."""
    return gym["price_max"]


def middle_price(gym, load):
    """Проверка: одна цена весь день посередине между минимальной и максимальной."""
    return round((gym["price_min"] + gym["price_max"]) / 2 / ROUND) * ROUND


def distance_km(lat1, lon1, lat2, lon2):
    return 6371 * np.hypot(np.radians(lat2 - lat1), np.radians(lon2 - lon1) * np.cos(np.radians(lat1)))


def make_clients(gyms, rng):
    lat = np.array([g["lat"] for g in gyms])
    lon = np.array([g["lon"] for g in gyms])
    clients = []
    for _ in range(N_CLIENTS):
        g = int(rng.choice(len(GROUPS), p=[x["share"] for x in GROUPS]))
        group = GROUPS[g]
        # дом (район) — случайная точка в прямоугольнике, где стоят залы
        home_lat, home_lon = rng.uniform(lat.min(), lat.max()), rng.uniform(lon.min(), lon.max())
        hours, _ = group["slots"][rng.choice(len(group["slots"]), p=[share for _, share in group["slots"]])]
        dist = distance_km(home_lat, home_lon, lat, lon)
        clients.append({
            "group": g,
            "age": int(rng.integers(group["ages"][0], group["ages"][1] + 1)),
            "pref": int(rng.choice(list(hours))),
            "flex": int(rng.integers(0, FLEX_MAX + 1)),
            "budget": float(rng.uniform(*group["budget"])),
            "price_weight": float(rng.uniform(*group["price_weight"])),
            "gyms": [(int(i), float(dist[i])) for i in np.argsort(dist)[:NEAREST]],
        })
    return clients


def best_choice(client, gyms, load, ours, price_of):
    """Лучший (зал, час) для клиента или None, если подходящего нет."""
    best = None
    for gi, km in client["gyms"]:
        gym = gyms[gi]
        for k, hour in enumerate(HOURS):
            shift = abs(hour - client["pref"])
            if shift > client["flex"] or load[gi, k] >= CLOSE or ours[gi, k] >= gym["max_our_per_hour"]:
                continue
            price = price_of(gym, load[gi, k])
            if price > client["budget"]:
                continue
            score = (price * client["price_weight"] + KM_SOM * km
                     + LOAD_SOM * load[gi, k] * 100 + SHIFT_SOM * shift)
            if best is None or score < best[0]:
                best = (score, gi, k, price)
    return best


def run(gyms, clients, plan, price_of):
    """plan — дни: (день недели, порядок клиентов, кто сегодня идёт). price_of — правило цены."""
    hours, prices, who, empty, lost, peak_loads = [], [], [], [], 0, []
    for dow, order, goes in plan:
        # загрузка по часам: обычные посетители зала + наши визиты этого дня
        load = np.array([[min(1.0, base_load(h, dow) * gym_factor(g, h)) for h in HOURS] for g in gyms])
        ours = np.zeros(load.shape, dtype=int)  # наши визиты: не больше max_our_per_hour
        for c in order:
            if not goes[c]:
                continue
            choice = best_choice(clients[c], gyms, load, ours, price_of)
            if choice is None:
                lost += 1  # хотел пойти, но нет часа по цене, времени и местам
                continue
            _, gi, k, price = choice
            empty.append(load[gi, k] < EMPTY_LOAD)  # час был «пустым» до этого визита
            who.append(clients[c]["group"])
            load[gi, k] += 1 / gyms[gi]["capacity"]
            ours[gi, k] += 1
            hours.append(HOURS[k])
            prices.append(price)
        peak_loads.append(load[:, [HOURS.index(h) for h in PEAK]].mean())
    hours, prices, who, empty = np.array(hours), np.array(prices), np.array(who), np.array(empty)
    in_day = np.isin(hours, list(DAY))
    gym_income = np.round(prices * (1 - COMMISSION))  # залу — цена минус наша комиссия
    by_group = [{
        "visits": int((who == g).sum()),
        "share_day_11_17": round(float(in_day[who == g].mean()), 3),
        "avg_price": int(round(prices[who == g].mean())),
    } for g in range(len(GROUPS))]
    return {
        "visits": int(len(prices)),
        "lost": int(lost),
        "share_day_11_17": round(float(in_day.mean()), 3),
        "share_peak_18_21": round(float(np.isin(hours, list(PEAK)).mean()), 3),
        "share_empty_hours": round(float(empty.mean()), 3),
        "mean_load_peak_18_21": round(float(np.mean(peak_loads)), 3),
        "avg_price": int(round(prices.mean())),
        "gym_revenue": int(gym_income.sum()),
        "gym_revenue_day_11_17": int(gym_income[in_day].sum()),
        "commission": int(prices.sum() - gym_income.sum()),
        "by_group": by_group,
    }


def main():
    gyms = load_map_gyms()
    if not gyms:
        raise SystemExit("Нет model/osm_points.json — сначала запустите model/fetch_osm_points.py")
    rng = np.random.default_rng(SEED)
    clients = make_clients(gyms, rng)
    # Одни и те же люди, дни и порядок в обоих сценариях
    plan = [(d % 7, rng.permutation(N_CLIENTS), rng.random(N_CLIENTS) < TRAIN_PROB) for d in range(DAYS)]
    fixed = run(gyms, clients, plan, fixed_price)
    dynamic = run(gyms, clients, plan, dynamic_price)
    middle = run(gyms, clients, plan, middle_price)
    extra = dynamic["gym_revenue"] - fixed["gym_revenue"]
    extra_vs_middle = dynamic["gym_revenue"] - middle["gym_revenue"]
    n_in_group = [sum(c["group"] == g for c in clients) for g in range(len(GROUPS))]
    # «Сценарий масштаба» (docs/SCALE.md E): наша цена по загрузке, пересчёт 2 недель на неделю и на месяц (30 дней)
    week, month = 7 / DAYS, 30 / DAYS
    scale = {
        "n_gyms": len(gyms), "n_clients": N_CLIENTS,
        "visits_per_week": int(round(dynamic["visits"] * week)),
        "share_empty_hours": dynamic["share_empty_hours"],
        "gym_revenue_per_month": int(round(dynamic["gym_revenue"] * month, -3)),
        "commission_per_month": int(round(dynamic["commission"] * month, -3)),
        "avg_price": dynamic["avg_price"],
    }

    out = {
        "source": "simulation",
        "note": "Условные клиенты, параметры — наши предположения, уточняем по интервью. Это не пользователи и не данные.",
        "n_clients": N_CLIENTS, "days": DAYS, "n_gyms": len(gyms), "seed": SEED,
        "assumptions": [
            f"{N_CLIENTS} условных клиентов 16–60 лет, дом (район) — случайная точка в Бишкеке; каждый смотрит {NEAREST} ближайших залов",
            "≈40% студенты 16–24: удобно днём 11–16 (между парами) или вечером 18–21; бюджет 200–450 сом, к цене очень чувствительны",
            "≈40% работающие 25–40: утром 7–8 до работы или вечером 18–21; бюджет 300–650 сом, к цене менее чувствительны",
            "≈20% 40–60 лет: утром 7–10 или днём 11–16; бюджет 250–600 сом",
            f"сдвинуться от удобного часа готовы на 0–{FLEX_MAX} часа; в среднем 3 тренировки в неделю",
            f"выбор: цена × чувствительность + {KM_SOM} сом за км + {LOAD_SOM} сом за 1% загрузки "
            f"+ {SHIFT_SOM} сом за час сдвига — берут самый выгодный вариант",
            "фиксированная цена — как сегодня: разовое посещение по одной цене весь день (≈ максимальная цена зала)",
            "загрузка без нас — та же кривая, что в синтетике; от 95% и после наших мест на час продажа закрыта в обоих сценариях",
        ],
        "groups": [{"name": g["name"], "share": g["share"], "n_clients": n} for g, n in zip(GROUPS, n_in_group)],
        "empty_load": EMPTY_LOAD,
        "fixed": fixed,
        "dynamic": dynamic,
        "middle": middle,  # проверка: одна цена посередине между минимальной и максимальной
        "extra_gym_revenue": int(extra),
        "extra_gym_revenue_share": round(extra / fixed["gym_revenue"], 3),
        "extra_vs_middle_share": round(extra_vs_middle / middle["gym_revenue"], 3),
        "scale": scale,
    }
    with open(Path(__file__).resolve().parent / "simulation.json", "w", encoding="utf-8") as f:  # для README, раздел «Масштаб»
        json.dump(out, f, ensure_ascii=False, indent=1)

    print(f"Условных клиентов: {N_CLIENTS}, дней: {DAYS}, залов: {len(gyms)} (параметры — наши предположения)")
    rows = [("Визитов", "visits", "{}"), ("Не нашли подходящий час", "lost", "{}"),
            ("Доля визитов 11–17", "share_day_11_17", "{:.0%}"), ("Доля визитов 18–21", "share_peak_18_21", "{:.0%}"),
            ("Доля визитов в пустые часы", "share_empty_hours", "{:.0%}"),
            ("Средняя загрузка 18–21", "mean_load_peak_18_21", "{:.1%}"), ("Средняя цена визита, сом", "avg_price", "{}"),
            ("Выручка залов, сом", "gym_revenue", "{:,}"), ("  из них 11–17, сом", "gym_revenue_day_11_17", "{:,}")]
    print(f"{'':26s} {'разовая':>10s} {'по загрузке':>12s} {'середина':>10s}")
    for name, key, fmt in rows:
        print(f"{name:26s} {fmt.format(fixed[key]):>10s} {fmt.format(dynamic[key]):>12s} {fmt.format(middle[key]):>10s}")
    print(f"Доп. выручка залов: {extra:+,} сом ({out['extra_gym_revenue_share']:+.0%} к разовой цене; "
          f"{out['extra_vs_middle_share']:+.0%} к цене посередине)")
    for g, group in enumerate(GROUPS):
        f, d = fixed["by_group"][g], dynamic["by_group"][g]
        print(f"  {group['name']:18s} ({n_in_group[g]} чел.): визитов {f['visits']} → {d['visits']}, "
              f"днём 11–17 {f['share_day_11_17']:.0%} → {d['share_day_11_17']:.0%}")
    print(f"Масштаб (по загрузке): {scale['visits_per_week']} визитов в неделю, выручка залов "
          f"{scale['gym_revenue_per_month']:,} сом/мес, наша комиссия {scale['commission_per_month']:,} сом/мес")
    print("Сохранено: data/simulation.json")


if __name__ == "__main__":
    main()
