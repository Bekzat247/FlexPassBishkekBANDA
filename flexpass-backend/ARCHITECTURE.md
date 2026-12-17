# Как устроен код FlexPass — для команды

Коротко: **Python-модель готовит прогноз → бэкенд FastAPI кладёт его в PostgreSQL и ведёт брони, баланс, кабинет зала и выплаты → сайт на React берёт всё через API и показывает**. Это два репозитория: `flexpass-backend` (этот: `backend/`, `model/`, `data/`) и `flexpass-frontend` (сайт: `src/`, `public/`).

```
flexpass-backend (этот репозиторий, компьютер команды)           flexpass-frontend (сайт, браузер)
──────────────────────────────────────────────────────           ─────────────────────────────────────────
model/fetch_weather.py   → model/data/weather.csv                 #/  #/map  #/visits  #/profile    «Клиент»
model/fetch_catalog.py   → data/catalog.json                      #/gym/g1  …/ai  …/money  …/settings «Зал»
model/fetch_osm_points.py→ model/osm_points.json (обучение)
model/generate_synthetic → model/data/occupancy.csv                      ▲
model/train.py           → data/forecast.json, data/metrics.json …        │ src/lib/api.js — запросы по адресу
model/month_estimate.py  → data/month_estimate.json                      │ VITE_API_URL (127.0.0.1:8000 или туннель)
model/train_public.py    → data/metrics_public.json                      │
                                  │                                       │
backend/manage.py seed / refresh-model                                    │
          ▼                                                               │
PostgreSQL 17 ◄── backend/app (FastAPI, uvicorn 127.0.0.1:8000): /api/… ──┘

backend/manage.py export-static → снимок data/*.json в flexpass-frontend/public/data — для демо-режима сайта без сервера
```

Сайт подробно (страницы, компоненты, хуки, три языка, как добавить экран) — `FRONTEND.md` в репозитории `flexpass-frontend`. Бэкенд (API, база, запуск, безопасность) — [BACKEND.md](BACKEND.md).

## Данные модели `data/`

Их отдаёт API: залы и прогноз — `/api/site`, каталог — `/api/places`, файлы для вкладки «Прогноз AI» — `/api/model/{имя}`. Копию для демо-режима сайта (когда сервер выключен) делает `manage.py export-static`.

| Файл | Кто создаёт | Что внутри |
|---|---|---|
| `gyms.json` | вручную (по SPEC §5) | 3 выдуманных зала-примера («Пример: …»): вид, класс, вместимость, мин./макс. цена, мест в час, выдуманная точка на карте. Единственный источник данных о них. |
| `forecast.json` | `train.py` | Прогноз загрузки залов-примеров по часам на 7 дней и «факт» сегодня до текущего часа. Поле `source` — откуда данные. |
| `catalog.json` | `fetch_catalog.py` | Каталог настоящих мест (OSM + `backend/data/places_manual.json`): только факты, без цифр. |
| `month_estimate.json` | `month_estimate.py` | Оценка дальше 7 дней («типичная неделя») и её точность на тесте. |
| `revenue_weeks.json` | `manage.py export-static` | Доход залов-примеров по неделям (синтетика) — для демо без сервера. |
| `metrics.json`, `test_week.json`, `feature_importance.json` | `train.py` | Метрики на тесте, прогноз и факт за тестовую неделю, важность признаков. |
| `metrics_public.json`, `test_public.json` | `train_public.py` | Проверка на открытых данных (спортзал в США). |

## Модель `model/`

Порядок запуска — в README («Как запустить»). Все скрипты берут общие настройки из `common.py` (часы 07–22, 12 недель истории, 14 дней теста, seed 42, часовой пояс Бишкека).

| Файл | Что делает |
|---|---|
| `fetch_weather.py` | Погода Бишкека по часам из Open-Meteo: 12 недель истории + неделя прогноза → `model/data/weather.csv`. |
| `fetch_catalog.py` | Каталог настоящих мест для сайта: OpenStreetMap (Overpass API) в прямоугольнике Бишкека, только фитнес, йога, пилатес; без названия, школы, бани, уличные площадки — не берёт. Добавляет ручные места из `backend/data/places_manual.json` (`--offline` — без интернета). → `data/catalog.json`. |
| `fetch_osm_points.py` | Точки для обучения модели: координаты спортзалов из OSM, остальное смоделировано (seed 42) → `model/osm_points.json`. Не ответил сервер — останавливается, точки не выдумывает. |
| `gyms_training.json`, `osm_points.json` | Ещё 5 синтетических залов и 50 точек — только для обучения (на сайте их нет). 3 зала-примера модель берёт из `data/gyms.json`. |
| `generate_synthetic.py` | Синтетическая загрузка по нашим правилам: кривая по часам (будни, суббота, воскресенье), поправки по виду и классу зала, погода, шум. Сначала 8 синтетических залов (g1…g8), потом точки карты → `model/data/occupancy.csv`. |
| `train.py` | Главный скрипт: признаки → разбиение по времени (обучение / валидация / тест) → LightGBM и два простых метода → метрики → финальная модель → прогноз на 7 дней → `data/*.json`, `REPORT.md`, графики. Учится на всех залах, метрики — по 8 синтетическим залам; на сайт — прогноз только залов-примеров. |
| `train_public.py` | Тот же метод на реальных открытых данных (OpenML 43752). Кэш скачивания — `model/data/public/`, в git не кладём. Дописывает свой раздел в `REPORT.md` (`train.py` его сохраняет). |
| `simulate_market.py` | 2000 условных клиентов 16–60 лет в трёх группах (`GROUPS`: студенты, работающие, 40–60 лет) × 2 недели на 50 точках карты: разовая цена против нашей цены по загрузке на одних и тех же людях → `model/simulation.json`, график — `plot_simulation.py` (README «Масштаб»). |
| `month_estimate.py` | Оценка дальше 7 дней и её проверка на тестовом периоде модели → `data/month_estimate.json`. |
| `REPORT.md` | Отчёт о модели простыми словами. Создаётся скриптами — руками не править. |
| `figures/` | Графики прогноз/факт. |

`model/data/` — CSV для модели (синтетика и погода, можно пересоздать скриптами). Сырые выгрузки реальных залов класть в `model/data/real/` — эта папка в `.gitignore`.

## Где что менять

- **Изменить зал-пример** → `data/gyms.json`, потом `generate_synthetic.py` и `train.py` (поменяется и обучение), `manage.py seed`, `manage.py export-static`.
- **Добавить место в каталог вручную** → `backend/data/places_manual.json`, `fetch_catalog.py --offline`, `manage.py seed` (README, «Каталог и карта»).
- **Обновить прогноз на сегодня** (например, перед показом) → `manage.py refresh-model` (погода, синтетика, обучение, прогноз в базу).
- **Новый адрес API для сайта** → `.env.local` в репозитории `flexpass-frontend` (`VITE_API_URL=…`), перезапустить `npm run dev`.
- **Разрешить сайту с другого адреса звать API** → `FLEXPASS_CORS` (список адресов через запятую) или `FLEXPASS_CORS_REGEX` в `backend\.env`, перезапустить бэкенд.
- **Настоящий зал с цифрами** — только когда зал сам зарегистрировался и команда его одобрила (`manage.py approve-gym`), или по его письменному согласию.
- **Группы условных клиентов в симуляции** → `GROUPS` в `model/simulate_market.py`, потом запустить его заново.
- **Формула цены, тексты, экраны, цвета** — в репозитории `flexpass-frontend` (`src/lib/config.js`, `src/i18n/`, `src/pages/`, `src/styles/style.css`).

## Правила, которые нельзя нарушать

- В репозитории не кладём ничего из `research/` и `partners/`: там интервью и контакты.
- Залы-примеры выдуманные («Пример: …», без слова «демо»). Рядом с настоящим названием — никаких выдуманных цифр: только факты из OSM или со слов самого места.
- Всё синтетическое и смоделированное подписано как синтетическое и смоделированное — в JSON (`source`), на сайте и в README.
- Сырые данные реальных залов в репозиторий не коммитим — только метрики.
- Никаких настоящих платежей. Пароли — только хэш scrypt, секреты — в `backend/.env` и `backend/.secrets/` (не в git).
