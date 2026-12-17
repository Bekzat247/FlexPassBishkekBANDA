"""Проверка нашего метода на РЕАЛЬНЫХ открытых данных — docs/SCALE.md, часть A.

Синтетику мы придумали сами, поэтому на ней модель может «выучить наши же правила».
Здесь тот же метод (те же признаки-лаги, LightGBM, те же простые методы для сравнения)
проверяется на настоящем поведении людей.

Датасет: «Crowdedness-at-the-Campus-Gym», OpenML data_id = 43752 — число людей в студенческом
спортзале университета в США примерно каждые 10 минут, 14.08.2015 – 18.03.2017.
Это НЕ Бишкек. Скачивается без логина, кэш — model/data/public/ (в git не кладём, скрипт качает сам).

Выходы: data/metrics_public.json, data/test_public.json, model/figures/test_public.png,
        раздел «Проверка на реальных открытых данных» в model/REPORT.md.

Запуск:  python model/train_public.py
"""
import json
import sys

import lightgbm as lgb
import matplotlib
import numpy as np
import pandas as pd

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

from common import DATA_DIR, FIG_DIR, MODEL_DIR, PUBLIC_HEADING, SEED, SITE_DATA_DIR  # noqa: E402

OPENML_ID = 43752
PUBLIC_DIR = DATA_DIR / "public"
OPEN_HOURS = list(range(6, 24))   # 06:00–23:00; ночью (00–05) зал закрыт или почти пуст
DAY_HOURS = range(11, 18)         # 11:00–17:00, как у нас
TEST_DAYS, VAL_DAYS = 28, 7       # тест — последние 4 недели, валидация — неделя перед ними
FEATURES = ["hour", "day_of_week", "is_weekend", "is_holiday", "temperature", "is_during_semester",
            "lag_168", "lag_24", "mean_same_hour_4w"]
FEATURE_RU = {
    "hour": "час", "day_of_week": "день недели", "is_weekend": "выходной", "is_holiday": "праздник",
    "temperature": "температура", "is_during_semester": "идёт семестр", "lag_168": "тот же час неделю назад",
    "lag_24": "тот же час вчера", "mean_same_hour_4w": "среднее того же часа за 4 недели",
}


# ---------- 1. Данные ----------

def download():
    """Скачать датасет с OpenML (без логина). Если не получилось — честно сообщаем и выходим."""
    from sklearn.datasets import fetch_openml
    try:
        return fetch_openml(data_id=OPENML_ID, as_frame=True, data_home=str(PUBLIC_DIR))
    except Exception as e:  # нет интернета, OpenML недоступен
        sys.exit("ОШИБКА: не получилось скачать датасет с OpenML (data_id = 43752).\n"
                 f"Причина: {e}\nСинтетикой его не подменяем. Проверьте интернет и запустите ещё раз.")


def hourly_table(raw: pd.DataFrame) -> pd.DataFrame:
    """Замеры раз в ~10 минут → среднее число людей за час. Время — местное время зала."""
    raw = raw.copy()
    raw["datetime"] = pd.to_datetime(raw["date"].str.strip("'").str[:19]).dt.floor("h")
    h = raw.groupby("datetime").agg(
        people=("number_people", "mean"),
        temperature=("temperature", "mean"),
        is_holiday=("is_holiday", "max"),
        is_during_semester=("is_during_semester", "max"),
    ).reset_index()
    h["temperature"] = ((h["temperature"] - 32) * 5 / 9).round(1)  # °F → °C
    return h


def last_continuous_day(h: pd.DataFrame) -> pd.Timestamp:
    """Последний день перед большим пропуском (неделя и больше без данных).
    После 06.01.2017 сбор данных прерывался, дальше дни неполные — их не берём."""
    days = pd.Series(sorted(h["datetime"].dt.normalize().unique()))
    big_gap = days.diff().dt.days >= 7
    return days[big_gap.idxmax() - 1] if big_gap.any() else days.iloc[-1]


def make_frame(h: pd.DataFrame, last_day: pd.Timestamp) -> pd.DataFrame:
    """Полная сетка день × час 06–23 (пропуски — пустые), календарь и лаги — как в train.py."""
    days = pd.date_range(h["datetime"].min().normalize(), last_day, freq="D")
    grid = pd.DataFrame([(d + pd.Timedelta(hours=x)) for d in days for x in OPEN_HOURS], columns=["datetime"])
    df = grid.merge(h, on="datetime", how="left")
    df["date"] = df["datetime"].dt.normalize()
    df["hour"] = df["datetime"].dt.hour
    df["day_of_week"] = df["datetime"].dt.day_of_week
    df["is_weekend"] = (df["day_of_week"] >= 5).astype(int)
    # календарь дня известен заранее: берём его из других часов того же дня
    for col in ["is_holiday", "is_during_semester"]:
        df[col] = df.groupby("date")[col].transform("max").ffill().fillna(0)

    df = df.sort_values(["hour", "date"])
    same_hour = df.groupby("hour")["people"]
    df["lag_24"] = same_hour.shift(1)
    df["lag_168"] = same_hour.shift(7)
    df["mean_same_hour_4w"] = pd.concat([same_hour.shift(7 * k) for k in (1, 2, 3, 4)], axis=1).mean(axis=1)
    return df.sort_values("datetime").reset_index(drop=True)


# ---------- 2. Модель и проверка (одно «окно» теста) ----------

def run_fold(df: pd.DataFrame, test_end: pd.Timestamp) -> dict:
    test_start = test_end - pd.Timedelta(days=TEST_DAYS - 1)
    val_start = test_start - pd.Timedelta(days=VAL_DAYS)
    known = df[df["people"].notna()]
    fit = known[known["date"] < val_start]
    val = known[(known["date"] >= val_start) & (known["date"] < test_start)]
    # тест: только часы, где есть факт и оба простых метода (чтобы сравнение было честным)
    test = known[(known["date"] >= test_start) & (known["date"] <= test_end)
                 & known["lag_168"].notna() & known["mean_same_hour_4w"].notna()].copy()

    model = lgb.LGBMRegressor(objective="l1", n_estimators=3000, learning_rate=0.05, num_leaves=31,
                              min_child_samples=20, random_state=SEED, verbose=-1)
    model.fit(fit[FEATURES], fit["people"], eval_X=val[FEATURES], eval_y=val["people"],
              eval_metric="l1", callbacks=[lgb.early_stopping(100, verbose=False)])
    test["pred"] = np.clip(model.predict(test[FEATURES]), 0, None)

    # «Максимум за год» — самый загруженный час за 365 дней до конца теста: от него считаем п.п.
    year = known[known["date"] > test_end - pd.Timedelta(days=365)]
    max_year = float(year.loc[year["date"] <= test_end, "people"].max())

    def mae(err):
        return float(np.mean(np.abs(err)))

    err = {"model": test["pred"] - test["people"],
           "baseline_week": test["lag_168"] - test["people"],
           "baseline_4w": test["mean_same_hour_4w"] - test["people"]}
    day = test["hour"].isin(DAY_HOURS)
    m = {
        "test_period": [str(test_start.date()), str(test_end.date())],
        "val_period": [str(val_start.date()), str((test_start - pd.Timedelta(days=1)).date())],
        "train_period": [str(fit["date"].min().date()), str((val_start - pd.Timedelta(days=1)).date())],
        "max_people_year": round(max_year, 1),
        "mean_people_test": round(float(test["people"].mean()), 1),
        "n_test_hours": int(len(test)),
        "n_train_hours": int(len(fit)),
        "best_iteration": int(model.best_iteration_),
        # первый день теста, когда семестр уже закончился (каникулы), если такой есть
        "break_start_in_test": next((str(d.date()) for d, v in test.groupby("date")["is_during_semester"].max().items() if v == 0), None),
    }
    for name, e in err.items():
        m[f"mae_{name}_people"] = round(mae(e), 2)
        m[f"mae_{name}_pp"] = round(mae(e) / max_year * 100, 1)
        m[f"mae_{name}_day_pp"] = round(mae(e[day]) / max_year * 100, 1)
    m["share_hours_err_lt_10pp"] = round(float(np.mean(np.abs(err["model"]) / max_year < 0.10)), 3)
    imp = model.booster_.feature_importance(importance_type="gain")
    m["importance"] = sorted(({"feature": f, "importance": round(float(v / imp.sum()), 4)}
                              for f, v in zip(FEATURES, imp)), key=lambda r: -r["importance"])
    return m, test


# ---------- 3. Выходы ----------

def plot_week(week: pd.DataFrame, path):
    fig, ax = plt.subplots(figsize=(11, 3.6))
    ax.plot(week["datetime"], week["people"], label="факт", color="#222", lw=1.6)
    ax.plot(week["datetime"], week["pred"], label="модель", color="#1f77b4", lw=1.6)
    ax.plot(week["datetime"], week["lag_168"], label="неделю назад", color="#ff7f0e", lw=1, ls="--")
    ax.set_ylabel("людей в зале (среднее за час)")
    ax.set_title("Реальные открытые данные (спортзал университета в США, OpenML 43752): последняя неделя теста")
    ax.legend(loc="upper left", ncol=3)
    ax.grid(alpha=0.3)
    fig.tight_layout()
    fig.savefig(path, dpi=110)
    plt.close(fig)


def report_section(m: dict, extra: dict) -> str:
    def row(name, key, fold):
        return (f"| {name} | {fold[f'mae_{key}_people']} | {fold[f'mae_{key}_pp']} | {fold[f'mae_{key}_day_pp']} |")
    better = round((1 - m["mae_model_people"] / m["mae_baseline_week_people"]) * 100)
    better4w = round((1 - m["mae_model_people"] / m["mae_baseline_4w_people"]) * 100)
    better_x = round((1 - extra["mae_model_people"] / extra["mae_baseline_week_people"]) * 100)
    better4w_x = round((1 - extra["mae_model_people"] / extra["mae_baseline_4w_people"]) * 100)
    holiday = (f", а с {m['break_start_in_test']} — каникулы: самый важный признак модели — «тот же час вчера», поэтому она быстрее подстраивается под новый режим, а «неделю назад» и «среднее за 4 недели» ещё помнят семестр." if m.get("break_start_in_test") else ".")
    imp = ", ".join(f"«{FEATURE_RU[r['feature']]}» ({r['importance']:.0%})" for r in m["importance"][:3])
    return f"""{PUBLIC_HEADING}

> **Это не Бишкек:** открытые данные студенческого спортзала университета в США (данные собраны с согласия университета и зала — так сказано в описании датасета). Проверяем, что метод работает на **настоящем поведении людей**, а не на наших правилах. Для Бишкека нужны данные залов — пилот. Раздел пишет `model/train_public.py`.

- Датасет: [Crowdedness-at-the-Campus-Gym, OpenML {OPENML_ID}](https://www.openml.org/d/{OPENML_ID}), лицензия на OpenML: «{m['license']}». Число людей в зале примерно каждые 10 минут, 14.08.2015 – 18.03.2017, плюс температура, праздники, семестр.
- Подготовка: среднее число людей за час; ночь (00–05) убрали — зал закрыт или почти пуст, остались часы 06–23. После {m['data_last_day']} сбор данных прерывался (пропуски по 1–3 недели, дальше неполные дни), поэтому берём данные до этой даты.
- Метод тот же, что у нас: LightGBM (L1), признаки — час, день недели, выходной, праздник, температура, идёт ли семестр, тот же час вчера и неделю назад, среднее того же часа за 4 недели. Те же простые методы для сравнения.
- Разбиение по времени: обучение {m['train_period'][0]} … {m['train_period'][1]} → валидация {m['val_period'][0]} … {m['val_period'][1]} → **тест {m['test_period'][0]} … {m['test_period'][1]}** (последние 4 недели, {m['n_test_hours']} часов; модель их не видела).
- Ошибка в людях и в п.п. — в процентах от самого загруженного часа за год ({m['max_people_year']:.0f} чел. ≈ «полный зал»).

### Тест: последние 4 недели (конец семестра и зимние каникулы)
| Метод | MAE, людей | MAE, п.п. | MAE 11–17, п.п. |
|---|---|---|---|
{row("**Модель (LightGBM)**", "model", m)}
{row("Тот же час неделю назад", "baseline_week", m)}
{row("Среднее за 4 недели", "baseline_4w", m)}

Модель точнее «недели назад» на {better}% и «среднего за 4 недели» на {better4w}%. В эти недели людей мало (в среднем {m['mean_people_test']} чел. в час){holiday}

### Дополнительная проверка: 4 недели обычного семестра ({extra['test_period'][0]} … {extra['test_period'][1]})
Чтобы результат не держался только на каникулах, повторили то же самое на 4 неделях раньше (обучение — только на данных до них).

| Метод | MAE, людей | MAE, п.п. | MAE 11–17, п.п. |
|---|---|---|---|
{row("**Модель (LightGBM)**", "model", extra)}
{row("Тот же час неделю назад", "baseline_week", extra)}
{row("Среднее за 4 недели", "baseline_4w", extra)}

Здесь модель точнее «недели назад» на {better_x}% и «среднего за 4 недели» на {better4w_x}%.

![Реальные данные: последняя неделя теста](figures/test_public.png)

Главные признаки (gain): {imp}.

**Вывод.** На настоящих посещениях метод работает: модель точнее обоих простых методов в обоих окнах теста. Это проверка метода, а не точность для Бишкека: другой город, другой зал, другой климат. Для Бишкека модель нужно обучить на данных наших залов (минимум 4 недели, docs/MODEL.md §8).
"""


def main():
    bunch = download()
    licence = bunch.details.get("licence", "не указана")
    h = hourly_table(bunch.frame)
    last_day = last_continuous_day(h)
    df = make_frame(h, last_day)

    main_fold, test = run_fold(df, last_day)
    # Дополнительное окно: на 5 недель раньше (4 недели теста + неделя валидации не пересекаются)
    extra_end = last_day - pd.Timedelta(days=TEST_DAYS + VAL_DAYS)
    extra_fold, _ = run_fold(df, extra_end)

    metrics = {
        "source": "public",
        "dataset": "Crowdedness-at-the-Campus-Gym",
        "openml_id": OPENML_ID,
        "url": f"https://www.openml.org/d/{OPENML_ID}",
        "license": licence,
        "place_note": "Студенческий спортзал университета в США. Это не Бишкек: проверяем метод на настоящем поведении людей.",
        "data_last_day": str(last_day.date()),
        "hours": [OPEN_HOURS[0], OPEN_HOURS[-1]],
        "unit_note": "MAE в людях (среднее за час) и в п.п. — в процентах от самого загруженного часа за год",
        "model_name": f"LightGBM {lgb.__version__}",
        **main_fold,
        "license_note": "Open Database License (ODbL): при использовании указываем источник — OpenML 43752.",
        "extra_check": {"name": "4 недели обычного семестра", **{k: v for k, v in extra_fold.items() if k != "importance"}},
    }

    last_week = test[test["date"] > last_day - pd.Timedelta(days=7)]
    test_public = {
        "source": "public",
        "unit": "people",
        "max_people_year": main_fold["max_people_year"],
        "timestamps": last_week["datetime"].dt.strftime("%Y-%m-%d %H:%M").tolist(),
        "actual": last_week["people"].round(1).tolist(),
        "pred": last_week["pred"].round(1).tolist(),
        "baseline_week": last_week["lag_168"].round(1).tolist(),
    }
    with open(SITE_DATA_DIR / "metrics_public.json", "w", encoding="utf-8") as f:
        json.dump(metrics, f, ensure_ascii=False, indent=1)
    with open(SITE_DATA_DIR / "test_public.json", "w", encoding="utf-8") as f:
        json.dump(test_public, f, ensure_ascii=False, indent=1)

    FIG_DIR.mkdir(exist_ok=True)
    plot_week(last_week, FIG_DIR / "test_public.png")

    # Раздел в REPORT.md: заменяем старый (если был) или дописываем в конец
    report = MODEL_DIR / "REPORT.md"
    old = report.read_text(encoding="utf-8") if report.exists() else ""
    i = old.find(PUBLIC_HEADING)
    base = (old[:i] if i >= 0 else old).rstrip()
    report.write_text(base + "\n\n" + report_section(metrics, metrics["extra_check"]), encoding="utf-8")

    m, x = metrics, metrics["extra_check"]
    print(f"Датасет: OpenML {OPENML_ID}, лицензия: {licence}")
    print(f"Данные до {m['data_last_day']}; тест {m['test_period'][0]} … {m['test_period'][1]}, {m['n_test_hours']} часов; "
          f"максимум за год {m['max_people_year']} чел.")
    for name, fold in (("Последние 4 недели", m), ("Обычный семестр", x)):
        print(f"{name}: MAE людей — модель {fold['mae_model_people']}, неделю назад {fold['mae_baseline_week_people']}, "
              f"среднее 4 недели {fold['mae_baseline_4w_people']} | п.п. — {fold['mae_model_pp']} / "
              f"{fold['mae_baseline_week_pp']} / {fold['mae_baseline_4w_pp']}")
    print("Сохранено: data/metrics_public.json, data/test_public.json, model/figures/test_public.png, раздел в REPORT.md")


if __name__ == "__main__":
    main()
