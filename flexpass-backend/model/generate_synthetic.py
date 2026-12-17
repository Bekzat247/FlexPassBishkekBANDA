"""Синтетическая загрузка залов (пока нет реальных данных) — docs/MODEL.md §3.

Все правила ниже ЗАДАНЫ НАМИ: кривые по часам, поправки по типу зала,
эффект погоды, шум. Модель потом должна «найти» эти правила в данных.

Выход:
  model/data/occupancy.csv        — 12 недель истории (до вчера)
  model/data/occupancy_today.csv  — сегодняшний день тем же генератором
                                    (сайт показывает из него «факт до текущего часа»)
Колонки: gym_id, datetime, load, people.  seed = 42.
"""
import argparse

import numpy as np
import pandas as pd

from common import DATA_DIR, HOURS, SEED, history_period, load_gyms, load_map_gyms, today_bishkek

# Доля вместимости по часам 07..22 (наблюдение Актилека)
WEEKDAY = [.15, .35, .40, .35, .25, .22, .22, .22, .25, .30, .50, .85, .95, .90, .65, .30]
SATURDAY = [.05, .10, .25, .40, .55, .60, .55, .45, .40, .40, .45, .50, .45, .35, .20, .10]
SUNDAY_FACTOR = 0.8

CLASS_HOURS = {8, 10, 12, 18, 19, 20}  # часы групповых занятий в студиях
NOISE_SIGMA = 0.05
CLOSED_DAY_PROB = 0.01


def base_load(hour: int, day_of_week: int) -> float:
    """Базовая кривая: будни, суббота, воскресенье = суббота × 0.8."""
    i = hour - 7
    if day_of_week < 5:
        return WEEKDAY[i]
    if day_of_week == 5:
        return SATURDAY[i]
    return SATURDAY[i] * SUNDAY_FACTOR


def gym_factor(gym: dict, hour: int) -> float:
    """Поправки по типу и классу зала."""
    f = 1.0
    if gym["type"] == "pool":
        if 11 <= hour <= 17:
            f *= 1.2
        elif 18 <= hour <= 21:
            f *= 0.9
    if gym["type"] in ("yoga", "pilates", "dance"):
        f *= 1.1 if hour in CLASS_HOURS else 0.3
    if gym["class"] == "premium" and 11 <= hour <= 17:
        f *= 1.3
    return f


def weather_factor(hour: int, temperature: float, precipitation: float) -> float:
    """Эффект погоды — ЗАДАН НАМИ, а не взят из реальных данных."""
    f = 1.0
    if temperature < -5 and 17 <= hour <= 21:
        f *= 1.08  # мороз: вечером больше людей в зале
    if precipitation > 0.5:
        f *= 0.95  # осадки: чуть меньше людей
    return f


def generate(gyms, days, weather, rng) -> pd.DataFrame:
    rows = []
    for gym in gyms:
        for day in days:
            closed = rng.random() < CLOSED_DAY_PROB  # редкий день: зал закрыт
            noise = rng.normal(0, NOISE_SIGMA, size=len(HOURS))
            for k, hour in enumerate(HOURS):
                ts = pd.Timestamp(day) + pd.Timedelta(hours=hour)
                temp, precip = weather.loc[ts, "temperature"], weather.loc[ts, "precipitation"]
                load = base_load(hour, ts.day_of_week) * gym_factor(gym, hour) \
                    * weather_factor(hour, temp, precip) + noise[k]
                load = 0.0 if closed else float(np.clip(load, 0, 1))
                rows.append({
                    "gym_id": gym["id"],
                    "datetime": ts.strftime("%Y-%m-%d %H:%M"),
                    "load": round(load, 3),
                    "people": int(round(load * gym["capacity"])),
                })
    return pd.DataFrame(rows)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--today", help="дата YYYY-MM-DD (по умолчанию — сегодня в Бишкеке)")
    args = parser.parse_args()

    today = today_bishkek(args.today)
    start, end = history_period(today)
    days = pd.date_range(start, today, freq="D")  # история + сегодня

    weather = pd.read_csv(DATA_DIR / "weather.csv", parse_dates=["datetime"]).set_index("datetime")
    if pd.Timestamp(start) < weather.index.min() or pd.Timestamp(today) + pd.Timedelta(hours=22) > weather.index.max():
        raise SystemExit("weather.csv не покрывает нужный период — сначала запустите model/fetch_weather.py")

    rng = np.random.default_rng(SEED)
    # Сначала 8 синтетических залов (их данные не меняются от числа точек карты), потом точки карты
    df = generate(load_gyms() + load_map_gyms(), days, weather, rng)

    is_today = df["datetime"].str.startswith(str(today))
    df[~is_today].to_csv(DATA_DIR / "occupancy.csv", index=False)
    df[is_today].to_csv(DATA_DIR / "occupancy_today.csv", index=False)

    hist = df[~is_today]
    print(f"История: {start} … {end}, строк: {len(hist)}; сегодня ({today}): {is_today.sum()} строк")
    closed_days = (hist.groupby(["gym_id", hist["datetime"].str[:10]])["load"].sum() == 0).sum()
    print(f"Дней, когда зал закрыт: {closed_days}")


if __name__ == "__main__":
    main()
