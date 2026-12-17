"""Скачивает почасовую погоду Бишкека из Open-Meteo (бесплатно, без ключа).

Период: 12 недель истории (как у синтетики) + неделя вперёд, начиная с сегодня (прогноз).
Выход: model/data/weather.csv — datetime, temperature, precipitation, source.

Запуск:  python model/fetch_weather.py            (сегодня по Бишкеку)
         python model/fetch_weather.py --today 2026-12-15
"""
import argparse
import json
import sys
import urllib.error
import urllib.request
from datetime import timedelta

import pandas as pd

from common import DATA_DIR, FORECAST_DAYS, LAT, LON, history_period, today_bishkek

ARCHIVE_URL = (
    "https://archive-api.open-meteo.com/v1/archive?latitude={lat}&longitude={lon}"
    "&start_date={start}&end_date={end}&hourly=temperature_2m,precipitation&timezone=Asia/Bishkek"
)
FORECAST_URL = (
    "https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
    "&hourly=temperature_2m,precipitation&timezone=Asia/Bishkek&past_days=7&forecast_days={days}"
)


def get_json(url: str) -> dict:
    """Скачать JSON. Если интернета нет — понятная ошибка и выход."""
    try:
        with urllib.request.urlopen(url, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Open-Meteo ответил ошибкой {e.code}: {body}") from e
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        sys.exit(
            "ОШИБКА: не получилось скачать погоду с Open-Meteo.\n"
            f"Причина: {e}\n"
            "Проверьте интернет и запустите скрипт ещё раз."
        )


def to_frame(data: dict, source: str) -> pd.DataFrame:
    h = data["hourly"]
    df = pd.DataFrame({
        "datetime": pd.to_datetime(h["time"]),
        "temperature": h["temperature_2m"],
        "precipitation": h["precipitation"],
    })
    df["source"] = source
    return df.dropna(subset=["temperature", "precipitation"])


def fetch_archive(start, end) -> pd.DataFrame:
    """Архив отстаёт на несколько дней: если конец периода «слишком свежий»,
    сдвигаем его назад, остальное возьмём из прогноза."""
    for back in range(0, 15):
        e = end - timedelta(days=back)
        try:
            data = get_json(ARCHIVE_URL.format(lat=LAT, lon=LON, start=start, end=e))
            return to_frame(data, "archive")
        except RuntimeError:
            continue
    raise RuntimeError("Архив Open-Meteo не отдал данные за период")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--today", help="дата YYYY-MM-DD (по умолчанию — сегодня в Бишкеке)")
    args = parser.parse_args()

    today = today_bishkek(args.today)
    start, end = history_period(today)
    last_day = today + timedelta(days=FORECAST_DAYS - 1)  # неделя вперёд
    print(f"Период: {start} … {end} (история) + {today} … {last_day} (прогноз)")

    archive = fetch_archive(start, end)
    forecast = to_frame(get_json(FORECAST_URL.format(lat=LAT, lon=LON, days=FORECAST_DAYS)), "forecast")

    # Полная сетка часов: от начала истории до 23:00 последнего дня прогноза
    grid = pd.DataFrame({"datetime": pd.date_range(f"{start} 00:00", f"{last_day} 23:00", freq="h")})

    # Приоритет: архив, потом прогноз (последние дни и будущее)
    both = pd.concat([archive, forecast]).drop_duplicates("datetime", keep="first")
    df = grid.merge(both, on="datetime", how="left")

    # Если где-то пусто — среднее за тот же час суток
    missing = df["temperature"].isna() | df["precipitation"].isna()
    if missing.any():
        hour = df["datetime"].dt.hour
        for col in ["temperature", "precipitation"]:
            df[col] = df[col].fillna(df.groupby(hour)[col].transform("mean"))
        df.loc[missing, "source"] = "filled"

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    out = DATA_DIR / "weather.csv"
    df["datetime"] = df["datetime"].dt.strftime("%Y-%m-%d %H:%M")
    df.to_csv(out, index=False)

    print(f"Сохранено: {out} ({len(df)} часов)")
    print("Источник часов:", df["source"].value_counts().to_dict())
    print(f"Температура: от {df['temperature'].min():.1f} до {df['temperature'].max():.1f} °C, "
          f"часов с осадками > 0.5 мм: {(df['precipitation'] > 0.5).sum()}")


if __name__ == "__main__":
    main()
