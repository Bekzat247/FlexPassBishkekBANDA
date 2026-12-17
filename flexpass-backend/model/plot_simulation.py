# График для README, раздел «Масштаб (симуляция)»: разовая цена против цены по загрузке на условных клиентах.
# Читает model/simulation.json (его пишет simulate_market.py), пишет model/figures/simulation.png.
# Запуск из корня репозитория:  python model/plot_simulation.py
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

HERE = Path(__file__).resolve().parent
s = json.loads((HERE / "simulation.json").read_text(encoding="utf-8"))
fixed, dyn = s["fixed"], s["dynamic"]

fig, axes = plt.subplots(1, 3, figsize=(11, 3.6))
items = [
    ("Визитов за 2 недели", fixed["visits"], dyn["visits"], "{:,.0f}"),
    ("Доля визитов 11:00–17:00", fixed["share_day_11_17"] * 100, dyn["share_day_11_17"] * 100, "{:.0f}%"),
    ("Выручка залов, млн сом", fixed["gym_revenue"] / 1e6, dyn["gym_revenue"] / 1e6, "{:.2f}"),
]
for ax, (title, a, b, fmt) in zip(axes, items):
    bars = ax.bar(["Разовая цена", "Цена по загрузке"], [a, b], color=["#9aa39d", "#8cc63f"])
    for bar, v in zip(bars, [a, b]):
        ax.text(bar.get_x() + bar.get_width() / 2, v, fmt.format(v).replace(",", " "), ha="center", va="bottom", fontsize=10)
    ax.set_title(title, fontsize=11)
    ax.spines[["top", "right"]].set_visible(False)
    ax.set_yticks([])
fig.suptitle(f"СИМУЛЯЦИЯ: {s['n_clients']} условных клиентов, {s['n_gyms']} залов, {s['days']} дней — не реальные данные", fontsize=11)
fig.tight_layout()
out = HERE / "figures" / "simulation.png"
fig.savefig(out, dpi=120)
print(f"Сохранено: {out}")
