"""Связь с Python-моделью (model/): прогноз и история посещаемости → PostgreSQL.

Модель не меняем: её скрипты пишут data/forecast.json и model/data/occupancy.csv,
бэкенд загружает их в базу. refresh_model() запускает тот же конвейер, что README «Как запустить».
"""
import csv
import json
import subprocess
import sys
from datetime import date

from . import settings

PIPELINE = ["fetch_weather.py", "generate_synthetic.py", "train.py"]


def load_forecasts(conn, path=None) -> int:
    """forecast.json → таблица forecasts (только залы, которые есть в базе)."""
    path = path or settings.DATA_DIR / "forecast.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    hours = data["hours"]
    known = {r["id"] for r in conn.execute("SELECT id FROM gyms").fetchall()}
    conn.execute("DELETE FROM forecasts")
    rows = []
    for gym_id, days in data["gyms"].items():
        if gym_id not in known:
            continue
        for day, d in days.items():
            actual = d.get("load_actual_sofar") or []
            for i, hour in enumerate(hours):
                a = actual[i] if i < len(actual) else None
                rows.append((gym_id, date.fromisoformat(day), hour, float(d["load_pred"][i]),
                             None if a is None else float(a)))
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO forecasts (gym_id, day, hour, load_pred, load_actual) VALUES (%s, %s, %s, %s, %s)", rows)
    set_meta(conn, "forecast_source", data.get("source", "synthetic"))
    set_meta(conn, "forecast_generated_at", data.get("generated_at") or "")
    set_meta(conn, "forecast_days", ",".join(data.get("days", [])))
    return len(rows)


def load_attendance(conn, path=None) -> int:
    """occupancy.csv (синтетика генератора) → attendance_hourly для залов из базы."""
    path = path or settings.MODEL_DIR / "data" / "occupancy.csv"
    if not path.exists():
        return 0
    known = {r["id"] for r in conn.execute("SELECT id FROM gyms").fetchall()}
    conn.execute("DELETE FROM attendance_hourly")
    rows = []
    with open(path, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["gym_id"] in known:
                rows.append((r["gym_id"], r["datetime"], int(float(r["people"])), float(r["load"])))
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO attendance_hourly (gym_id, ts, people, load, source) VALUES (%s, %s, %s, %s, 'synthetic')", rows)
    return len(rows)


def set_meta(conn, key: str, value: str) -> None:
    conn.execute("INSERT INTO meta (key, value) VALUES (%s, %s) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
                 (key, value))


def refresh_model(today: str | None = None) -> None:
    """Запустить конвейер модели (погода → синтетика → обучение) тем же Python, что и бэкенд."""
    for script in PIPELINE:
        cmd = [sys.executable, str(settings.MODEL_DIR / script)]
        if today:
            cmd += ["--today", today]
        print("→", " ".join(cmd[1:]), flush=True)
        subprocess.run(cmd, cwd=settings.APP_DIR, check=True)
