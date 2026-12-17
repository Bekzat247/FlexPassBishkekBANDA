# Оценка загрузки дальше 7 дней (календарь «Месяц» в «Прогнозе AI») и честная проверка её точности.
#
# Модель (train.py) прогнозирует 7 дней. Дальше — простая оценка: «типичная неделя» —
# средняя загрузка в тот же день недели и час за последние 4 недели. Сезон: у залов-примеров
# истории за прошлый год нет (синтетика с 22.09.2026), поэтому коэффициент сезона не считаем —
# это написано на экране; у настоящего зала с историей за год его можно добавить.
#
# Проверка: тот же тестовый период, что у модели (metrics.json → test_period). Оценку строим так,
# будто сегодня — конец обучения: последние 4 недели до этого дня, тестовые дни — на 8–21 день вперёд.
# Считаем ту же долю часов, что у модели: ошибка меньше 10 п.п. (10% вместимости).
#
# Запуск из корня репозитория:  python model/month_estimate.py
# Выход: data/month_estimate.json
import json
from pathlib import Path

import pandas as pd

from common import load_gyms, load_site_gyms

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
HOURS = list(range(7, 23))


def typical_week(df: pd.DataFrame, end: pd.Timestamp) -> pd.DataFrame:
    """Средняя загрузка по (зал, день недели, час) за 28 дней до end (end не входит)."""
    win = df[(df.datetime >= end - pd.Timedelta(days=28)) & (df.datetime < end)]
    return win.groupby(["gym_id", "dow", "hour"])["load"].mean()


def main():
    metrics = json.loads((DATA / "metrics.json").read_text(encoding="utf-8"))
    forecast = json.loads((DATA / "forecast.json").read_text(encoding="utf-8"))
    gyms = [g["id"] for g in load_gyms()]             # проверка — на тех же 8 синтетических залах, что у модели
    site = [g["id"] for g in load_site_gyms()]        # на сайт — только залы-примеры

    df = pd.read_csv(ROOT / "model" / "data" / "occupancy.csv", parse_dates=["datetime"])
    df = df[df.gym_id.isin(gyms) & df.datetime.dt.hour.isin(HOURS)].copy()
    df["dow"] = df.datetime.dt.day_of_week   # 0 — понедельник
    df["hour"] = df.datetime.dt.hour

    # --- Проверка на тестовом периоде модели ---
    test_from, test_to = (pd.Timestamp(d) for d in metrics["test_period"])
    origin = pd.Timestamp(metrics["train_period"][1]) + pd.Timedelta(days=1)   # день после конца обучения
    tw = typical_week(df, origin)
    test = df[(df.datetime >= test_from) & (df.datetime < test_to + pd.Timedelta(days=1))].copy()
    test["est"] = [tw.get((g, d, h)) for g, d, h in zip(test.gym_id, test.dow, test.hour)]
    test = test.dropna(subset=["est"])
    err_pp = (test["est"] - test["load"]).abs() * 100
    horizon = ((test.datetime.dt.normalize() - origin).dt.days + 1)

    # --- Оценка для сайта: типичная неделя последних 4 недель до первого дня прогноза ---
    first_day = pd.Timestamp(forecast["days"][0])
    tw_now = typical_week(df, first_day)
    week = {g: {str(d): [round(float(tw_now.get((g, d, h), float("nan"))), 3) for h in HOURS] for d in range(7)} for g in site}

    out = {
        "source": "synthetic",
        "method": "Типичная неделя: средняя загрузка в тот же день недели и час за последние 4 недели. "
                  "Сезон не учитываем: у залов-примеров нет истории за прошлый год.",
        "based_on": [str((first_day - pd.Timedelta(days=28)).date()), str((first_day - pd.Timedelta(days=1)).date())],
        "hours": HOURS,
        "weekday_note": "ключ — день недели: 0 — понедельник … 6 — воскресенье",
        "typical_week": week,
        "check": {
            "test_period": metrics["test_period"],
            "built_from": [str((origin - pd.Timedelta(days=28)).date()), str((origin - pd.Timedelta(days=1)).date())],
            "horizon_days": [int(horizon.min()), int(horizon.max())],
            "n_test_hours": int(len(test)),
            "share_hours_err_lt_10pp": round(float((err_pp < 10).mean()), 3),
            "mae_pp": round(float(err_pp.mean()), 1),
            "model_share_hours_err_lt_10pp": metrics["share_hours_err_lt_10pp"],
        },
    }
    (DATA / "month_estimate.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    c = out["check"]
    print(f"Оценка на {c['horizon_days'][0]}–{c['horizon_days'][1]} дней вперёд: ошибка < 10 п.п. в "
          f"{c['share_hours_err_lt_10pp']:.1%} часов (модель на 7 дней: {c['model_share_hours_err_lt_10pp']:.1%}), "
          f"MAE {c['mae_pp']} п.п., часов: {c['n_test_hours']}")


if __name__ == "__main__":
    main()
