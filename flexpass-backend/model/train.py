"""Модель загрузки залов: обучение, честная проверка и JSON для сайта — docs/MODEL.md §4–§7.

Шаги:
  1. Таблица «зал × день × час» с загрузкой, погодой и признаками-лагами.
  2. Разбиение по времени: обучение → валидация (последняя неделя обучения) → тест (последние 14 дней).
  3. LightGBM + два простых метода для сравнения. MAE в п.п. загрузки и в людях.
  4. Финальная модель на всей истории → прогноз на 7 дней (сегодня + 6), день за днём.
Выходы: data/forecast.json, metrics.json, test_week.json, feature_importance.json,
        model/REPORT.md, model/figures/*.png

Запуск:  python model/train.py
         python model/train.py --today 2026-12-15 --hour 14
"""
import argparse
import json
from datetime import datetime, timedelta

import lightgbm as lgb
import matplotlib
import numpy as np
import pandas as pd

matplotlib.use("Agg")  # рисуем в файл, без окна
import matplotlib.pyplot as plt  # noqa: E402

from common import (BISHKEK_TZ, DATA_DIR, FIG_DIR, FORECAST_DAYS, HOURS, MODEL_DIR, PUBLIC_HEADING,  # noqa: E402
                    SEED, SITE_DATA_DIR, TEST_DAYS, history_period, load_gyms, load_map_gyms, load_site_gyms, today_bishkek)

FEATURES = ["hour", "day_of_week", "is_weekend", "gym_id", "gym_type", "gym_class",
            "temperature", "precipitation", "lag_168", "lag_24", "mean_same_hour_4w"]
CATEGORICAL = ["gym_id", "gym_type", "gym_class"]
DAY_HOURS = range(11, 18)  # 11:00–17:00 — часы, которые мы в основном продаём
FIG_GYMS = ["g1", "g2"]    # два зала для графиков в REPORT.md
SOURCE_NOTE = {"synthetic": "синтетические данные (сгенерированы нами, docs/MODEL.md §3)"}


# ---------- 1. Данные и признаки ----------

def make_grid(gyms, first_day, last_day) -> pd.DataFrame:
    """Полная сетка зал × день × час 07–22 (чтобы сдвиг на 1 день = ровно вчера)."""
    days = pd.date_range(first_day, last_day, freq="D")
    rows = [(g["id"], d + pd.Timedelta(hours=h)) for g in gyms for d in days for h in HOURS]
    return pd.DataFrame(rows, columns=["gym_id", "datetime"])


def add_features(grid: pd.DataFrame, gyms, weather: pd.DataFrame) -> pd.DataFrame:
    info = pd.DataFrame(gyms)[["id", "type", "class", "capacity"]]
    info.columns = ["gym_id", "gym_type", "gym_class", "capacity"]
    df = grid.merge(info, on="gym_id").merge(weather, on="datetime", how="left")

    df["date"] = df["datetime"].dt.normalize()
    df["hour"] = df["datetime"].dt.hour
    df["day_of_week"] = df["datetime"].dt.day_of_week
    df["is_weekend"] = (df["day_of_week"] >= 5).astype(int)

    # Лаги: тот же зал, тот же час, N дней назад
    df = df.sort_values(["gym_id", "hour", "date"])
    same_hour = df.groupby(["gym_id", "hour"])["load"]
    df["lag_24"] = same_hour.shift(1)    # вчера
    df["lag_168"] = same_hour.shift(7)   # неделю назад
    df["mean_same_hour_4w"] = pd.concat([same_hour.shift(7 * k) for k in (1, 2, 3, 4)], axis=1).mean(axis=1)

    for col in CATEGORICAL:
        df[col] = pd.Categorical(df[col], categories=sorted(info[col].unique()))
    return df.sort_values(["gym_id", "datetime"]).reset_index(drop=True)


def load_source(source: str):
    """История (загрузка по часам) и сегодняшний факт. Реальные данные — шаг 10."""
    if source != "synthetic":
        raise SystemExit("Пока есть только --source synthetic (реальные данные — шаг 10)")
    hist = pd.read_csv(DATA_DIR / "occupancy.csv", parse_dates=["datetime"])
    today = pd.read_csv(DATA_DIR / "occupancy_today.csv", parse_dates=["datetime"])
    return hist[["gym_id", "datetime", "load"]], today[["gym_id", "datetime", "load"]]


# ---------- 2–3. Модель и проверка ----------

def make_model(n_estimators: int) -> lgb.LGBMRegressor:
    # objective="l1": учим ту же ошибку, которой меряем (MAE); выбрано по валидации, не по тесту
    return lgb.LGBMRegressor(objective="l1", n_estimators=n_estimators, learning_rate=0.05,
                             num_leaves=31, min_child_samples=20, random_state=SEED, verbose=-1)


def predict(model, X) -> np.ndarray:
    return np.clip(model.predict(X[FEATURES]), 0, 1)  # загрузка всегда от 0 до 1


def mae_pp(err) -> float:
    """MAE в процентных пунктах загрузки."""
    return round(float(np.mean(np.abs(err))) * 100, 1)


# ---------- Выходы ----------

def save_json(name, obj):
    with open(SITE_DATA_DIR / name, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)


def plot_test(test, gym, path):
    t = test[test["gym_id"] == gym]
    fig, ax = plt.subplots(figsize=(11, 3.6))
    ax.plot(t["datetime"], t["load"] * 100, label="факт", color="#222", lw=1.6)
    ax.plot(t["datetime"], t["pred"] * 100, label="модель", color="#1f77b4", lw=1.6)
    ax.plot(t["datetime"], t["lag_168"] * 100, label="неделю назад", color="#ff7f0e", lw=1, ls="--")
    ax.set_ylabel("загрузка, %")
    ax.set_ylim(0, 105)
    ax.set_title(f"Зал {gym}: прогноз и факт, последняя неделя теста (синтетические данные)")
    ax.legend(loc="upper left", ncol=3)
    ax.grid(alpha=0.3)
    fig.tight_layout()
    fig.savefig(path, dpi=110)
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", default="synthetic", choices=["synthetic"])
    parser.add_argument("--today", help="дата YYYY-MM-DD (по умолчанию — сегодня в Бишкеке)")
    parser.add_argument("--hour", type=int, help="текущий час (по умолчанию — сейчас в Бишкеке)")
    args = parser.parse_args()

    now = datetime.now(BISHKEK_TZ)
    today = today_bishkek(args.today)
    now_hour = args.hour if args.hour is not None else now.hour
    last_day = today + timedelta(days=FORECAST_DAYS - 1)
    start, end = history_period(today)

    demo_gyms = load_gyms()
    site_ids = {g["id"] for g in load_site_gyms()}   # залы-примеры сайта
    map_gyms = load_map_gyms()          # залы карты (docs/SCALE.md C): модель учится на всех залах
    gyms = demo_gyms + map_gyms
    demo_ids = {g["id"] for g in demo_gyms}
    weather = pd.read_csv(DATA_DIR / "weather.csv", parse_dates=["datetime"])[["datetime", "temperature", "precipitation"]]
    hist, today_actual = load_source(args.source)

    grid = make_grid(gyms, start, last_day).merge(hist, on=["gym_id", "datetime"], how="left")
    df = add_features(grid, gyms, weather)

    # --- Разбиение по времени (никакого случайного разбиения) ---
    known = df[(df["date"] <= pd.Timestamp(end)) & df["lag_168"].notna()]  # первая неделя — без лага
    test_start = pd.Timestamp(end) - pd.Timedelta(days=TEST_DAYS - 1)
    val_start = test_start - pd.Timedelta(days=7)
    fit_part = known[known["date"] < val_start]
    val = known[(known["date"] >= val_start) & (known["date"] < test_start)]
    test = known[known["date"] >= test_start].copy()

    model = make_model(2000)
    model.fit(fit_part[FEATURES], fit_part["load"], eval_X=val[FEATURES], eval_y=val["load"],
              eval_metric="l1", callbacks=[lgb.early_stopping(100, verbose=False)])
    best_iter = model.best_iteration_
    test["pred"] = predict(model, test)
    test = test[test["gym_id"].isin(demo_ids)].copy()  # метрики — на 8 демо-залах, как раньше

    # --- Метрики: модель и два простых метода ---
    err_model = test["pred"] - test["load"]
    err_week = test["lag_168"] - test["load"]
    err_4w = test["mean_same_hour_4w"] - test["load"]
    day = test["hour"].isin(DAY_HOURS)
    metrics = {
        "source": args.source,
        "test_period": [str(test_start.date()), str(end)],
        "model_name": f"LightGBM {lgb.__version__}",
        "mae_model_pp": mae_pp(err_model),
        "mae_baseline_week_pp": mae_pp(err_week),
        "mae_baseline_4w_pp": mae_pp(err_4w),
        "mae_model_day_pp": mae_pp(err_model[day]),
        "mae_baseline_week_day_pp": mae_pp(err_week[day]),
        "mae_baseline_4w_day_pp": mae_pp(err_4w[day]),
        "mae_model_people": round(float(np.mean(np.abs(err_model) * test["capacity"])), 2),
        "mae_baseline_week_people": round(float(np.mean(np.abs(err_week) * test["capacity"])), 2),
        "share_hours_err_lt_10pp": round(float(np.mean(np.abs(err_model) < 0.10)), 3),
        "share_hours_err_lt_10pp_baseline_week": round(float(np.mean(np.abs(err_week) < 0.10)), 3),
        "n_test_hours": int(len(test)),
        "n_train_hours": int(len(fit_part)),
        "train_period": [str(fit_part["date"].min().date()), str((val_start - pd.Timedelta(days=1)).date())],
        "val_period": [str(val_start.date()), str((test_start - pd.Timedelta(days=1)).date())],
        "best_iteration": int(best_iter),
        "n_gyms_train": len(gyms),
        "metrics_gyms": f"{len(demo_gyms)} синтетических залов (модель обучена на {len(gyms)} залах: "
                        f"{len(demo_gyms)} синтетических + {len(map_gyms)} точек карты)",
        "weather_effect_note": "Эффект погоды в синтетике задан нами: мороз ниже −5 °C → 17–21 ч загрузка ×1.08; осадки > 0.5 мм → ×0.95.",
    }

    # --- Финальная модель: вся история, то же число деревьев ---
    final = make_model(best_iter)
    final.fit(known[FEATURES], known["load"])
    imp = final.booster_.feature_importance(importance_type="gain")
    importance = sorted(({"feature": f, "importance": round(float(v / imp.sum()), 4)}
                         for f, v in zip(FEATURES, imp)), key=lambda r: -r["importance"])

    # --- Прогноз на сегодня ---
    today_rows = df[df["date"] == pd.Timestamp(today)].copy()
    today_rows["pred"] = predict(final, today_rows)
    today_rows = today_rows.merge(today_actual.rename(columns={"load": "actual"}), on=["gym_id", "datetime"], how="left")

    # Следующие дни — по одному. lag_24 для завтра = сегодня: факт до текущего часа,
    # дальше — прогноз. Для послезавтра и дальше lag_24 = наш же прогноз на вчера.
    known_now = today_rows["hour"] < now_hour
    today_rows["filled"] = np.where(known_now & today_rows["actual"].notna(), today_rows["actual"], today_rows["pred"])
    grid_f = grid.merge(today_rows[["gym_id", "datetime", "filled"]], on=["gym_id", "datetime"], how="left")
    grid_f["load"] = grid_f["load"].fillna(grid_f["filled"])
    grid_f = grid_f.drop(columns="filled")
    future_rows = []
    for k in range(1, FORECAST_DAYS):
        day_k = pd.Timestamp(today + timedelta(days=k))
        rows = add_features(grid_f, gyms, weather)
        rows = rows[rows["date"] == day_k].copy()
        rows["pred"] = predict(final, rows)
        future_rows.append(rows)
        # прогноз этого дня становится «историей» для следующего
        grid_f = grid_f.merge(rows[["gym_id", "datetime", "pred"]], on=["gym_id", "datetime"], how="left")
        grid_f["load"] = grid_f["load"].fillna(grid_f["pred"])
        grid_f = grid_f.drop(columns="pred")

    def by_gym(rows, col):
        return {g: [None if pd.isna(v) else round(float(v), 3) for v in part[col]]
                for g, part in rows.sort_values(["gym_id", "hour"]).groupby("gym_id", observed=True)}

    pred_today, actual_today = by_gym(today_rows, "pred"), by_gym(today_rows, "actual")
    future = [(str(rows["date"].iloc[0].date()), by_gym(rows, "pred")) for rows in future_rows]
    forecast = {
        "source": args.source,
        "generated_at": now.replace(microsecond=0).isoformat(),
        "timezone": "Asia/Bishkek",
        "days": [str(today)] + [d for d, _ in future],
        "hours": HOURS,
        "gyms": {g["id"]: {
            str(today): {"load_pred": pred_today[g["id"]], "load_actual_sofar": actual_today[g["id"]]},
            **{d: {"load_pred": pred[g["id"]]} for d, pred in future},
        } for g in demo_gyms if g["id"] in site_ids},   # на сайт — только залы-примеры
    }

    # --- test_week.json: последняя неделя теста, для графика на экране AI ---
    last_week = test[test["date"] > pd.Timestamp(end) - pd.Timedelta(days=7)]
    test_week = {"source": args.source}
    for g, part in last_week.groupby("gym_id", observed=True):
        if g not in site_ids:
            continue
        test_week[g] = {
            "timestamps": part["datetime"].dt.strftime("%Y-%m-%d %H:%M").tolist(),
            "actual": part["load"].round(3).tolist(),
            "pred": part["pred"].round(3).tolist(),
            "baseline_week": part["lag_168"].round(3).tolist(),
        }

    SITE_DATA_DIR.mkdir(parents=True, exist_ok=True)
    save_json("forecast.json", forecast)
    save_json("metrics.json", metrics)
    save_json("test_week.json", test_week)
    save_json("feature_importance.json", importance)

    # --- REPORT.md и графики ---
    FIG_DIR.mkdir(exist_ok=True)
    for g in FIG_GYMS:
        plot_test(last_week, g, FIG_DIR / f"test_{g}.png")
    per_gym = test.assign(e_m=err_model.abs(), e_w=err_week.abs()).groupby("gym_id", observed=True)[["e_m", "e_w"]].mean() * 100
    write_report(metrics, importance, per_gym, demo_gyms, args.source)

    m = metrics
    print(f"Источник: {SOURCE_NOTE[args.source]}")
    print(f"Тест: {m['test_period'][0]} … {m['test_period'][1]}, {m['n_test_hours']} зало-часов; деревьев: {best_iter}")
    print(f"MAE, п.п. (все часы / 11–17):  модель {m['mae_model_pp']} / {m['mae_model_day_pp']},  "
          f"неделю назад {m['mae_baseline_week_pp']} / {m['mae_baseline_week_day_pp']},  "
          f"среднее 4 недели {m['mae_baseline_4w_pp']} / {m['mae_baseline_4w_day_pp']}")
    print(f"MAE, людей: модель {m['mae_model_people']}, неделю назад {m['mae_baseline_week_people']}")
    print(f"Часов с ошибкой < 10 п.п.: модель {m['share_hours_err_lt_10pp']:.0%}, неделю назад {m['share_hours_err_lt_10pp_baseline_week']:.0%}")
    print("Сохранено: data/*.json, model/REPORT.md, model/figures/*.png")


FEATURE_RU = {
    "hour": "час", "day_of_week": "день недели", "is_weekend": "выходной", "gym_id": "зал",
    "gym_type": "вид зала", "gym_class": "класс зала", "temperature": "температура",
    "precipitation": "осадки", "lag_168": "тот же час неделю назад", "lag_24": "тот же час вчера",
    "mean_same_hour_4w": "среднее того же часа за 4 недели",
}


def write_report(m, importance, per_gym, gyms, source):
    names = {g["id"]: f"{g['name']} ({g['type']}, {g['class']})" for g in gyms}
    gym_rows = "\n".join(f"| {names[g]} | {r.e_m:.1f} | {r.e_w:.1f} |" for g, r in per_gym.iterrows())
    imp_rows = "\n".join(f"| {r['feature']} — {FEATURE_RU[r['feature']]} | {r['importance']:.1%} |" for r in importance)
    better = round(m["mae_baseline_week_pp"] / m["mae_model_pp"], 1)
    top3 = ", ".join(f"«{FEATURE_RU[r['feature']]}» ({r['importance']:.0%})" for r in importance[:3])
    weather_share = sum(r["importance"] for r in importance if r["feature"] in ("temperature", "precipitation"))
    shift_pct = m["mae_model_day_pp"] / 55  # 55 п.п. = отрезок 0.30…0.85 из формулы цены (SPEC §3)
    g1 = next(g for g in gyms if g["id"] == "g1")
    shift_som = shift_pct * (g1["price_max"] - g1["price_min"])
    text = f"""# REPORT — модель загрузки залов

> **Источник данных: {SOURCE_NOTE[source]}.** Эти цифры — проверка, что конвейер работает,
> а не доказательство точности на реальных залах. Файл создаёт `model/train.py`.

## Что сделали
- Данные: 8 демо-залов, часы 07–22, 12 недель истории (до вчера), погода Бишкека из Open-Meteo.
  Модель учится на {m['n_gyms_train']} залах: 8 синтетических (3 из них — примеры на сайте) и точки карты (координаты из OpenStreetMap, загрузка — та же синтетика). Метрики ниже — только на 8 синтетических залах.
- Модель: **{m['model_name']}** (поставился, запасной вариант не понадобился), функция потерь L1 (та же MAE, которой меряем; выбрана по валидации, тест в выборе не участвовал), {m['best_iteration']} деревьев — число выбрано ранней остановкой по валидации.
- Признаки: час, день недели, выходной, зал, вид и класс зала, температура, осадки, загрузка того же часа вчера и неделю назад, среднее того же часа и дня недели за 4 недели.
- Разбиение **по времени**, без перемешивания:
  обучение {m['train_period'][0]} … {m['train_period'][1]} →
  валидация {m['val_period'][0]} … {m['val_period'][1]} →
  **тест {m['test_period'][0]} … {m['test_period'][1]}** (14 дней, {m['n_test_hours']} зало-часов; модель их не видела).
- Базовые методы: «тот же час неделю назад» и «среднее того же часа и дня недели за 4 недели».

## Результат на тесте
| Метод | MAE, все часы, п.п. | MAE 11:00–17:00, п.п. |
|---|---|---|
| **Модель (LightGBM)** | **{m['mae_model_pp']}** | **{m['mae_model_day_pp']}** |
| Тот же час неделю назад | {m['mae_baseline_week_pp']} | {m['mae_baseline_week_day_pp']} |
| Среднее за 4 недели | {m['mae_baseline_4w_pp']} | {m['mae_baseline_4w_day_pp']} |

- Ошибка в людях: модель {m['mae_model_people']} чел. на зал в час, «неделю назад» — {m['mae_baseline_week_people']} чел.
- Часов, где ошибка модели меньше 10 п.п.: **{m['share_hours_err_lt_10pp']:.0%}** (у «неделю назад» — {m['share_hours_err_lt_10pp_baseline_week']:.0%}).

MAE по залам (п.п., все часы теста):

| Зал | Модель | Неделю назад |
|---|---|---|
{gym_rows}

## Прогноз и факт (последняя неделя теста)
![Зал g1](figures/test_g1.png)
![Зал g2](figures/test_g2.png)

## Важность признаков (доля вклада, gain)
| Признак | Вклад |
|---|---|
{imp_rows}

## Что это значит (простыми словами)
1. Модель ошибается в среднем на {m['mae_model_pp']} п.п. загрузки (около {m['mae_model_people']:.0f} чел. на зал), простой метод «как неделю назад» — на {m['mae_baseline_week_pp']} п.п. (модель точнее примерно в {better} раза). Но «среднее за 4 недели» почти так же хорошо ({m['mae_baseline_4w_pp']} п.п.): на синтетике с ровным недельным ритмом простое среднее — сильный соперник, а модель дополнительно учитывает погоду и вчерашний день.
2. Днём (11–17), когда мы в основном продаём визиты, ошибка модели {m['mae_model_day_pp']} п.п. Цена растёт от минимальной до максимальной на отрезке 55 п.п. загрузки, поэтому такая ошибка сдвигает цену в среднем не больше чем на {shift_pct:.0%} этого диапазона (для Демо-зала 1 — около {shift_som:.0f} сом).
3. Главные признаки: {top3}. Погода (температура и осадки) даёт {weather_share:.0%} вклада — эффект погоды в синтетике маленький, так мы его и заложили.

## Ограничения (честно)
- Данные синтетические: модель находит закономерности, которые **мы сами заложили** (кривые по часам, поправки по виду зала, шум σ = 5 п.п.). Шум случайный, поэтому ошибку ниже ≈ 4 п.п. получить нельзя в принципе.
- **Эффект погоды задан нами**, а не найден в реальности: мороз ниже −5 °C → вечером 17–21 ч загрузка ×1.08; осадки больше 0.5 мм → ×0.95.
- На тесте используется фактическая погода и вчерашний факт загрузки. В жизни прогноз на завтра опирается на прогноз погоды и на сегодняшний прогноз, поэтому ошибка будет немного больше.
- Прогноз на 2-й…7-й день вперёд опирается на наш же прогноз предыдущего дня (вместо факта «вчера») и на прогноз погоды, поэтому дальние дни менее точные. Они нужны для недельной тепловой карты «лучшие часы», цену на сегодня считаем по прогнозу на сегодня.
- Настоящее качество покажут реальные данные залов (минимум 4 недели, docs/MODEL.md §8). Тогда пересчитаем `train.py` и покажем обе версии.
"""
    # Раздел про реальные открытые данные пишет train_public.py — сохраняем его
    report = MODEL_DIR / "REPORT.md"
    old = report.read_text(encoding="utf-8") if report.exists() else ""
    if PUBLIC_HEADING in old:
        text = text.rstrip() + "\n\n" + old[old.find(PUBLIC_HEADING):]
    report.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
