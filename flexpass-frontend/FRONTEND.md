# FlexPass — фронтенд на React (для разработчика)

Сайт: React 18 + Vite, JavaScript (JSX, без TypeScript), React Router с `HashRouter`. Данные — бэкенд FastAPI + PostgreSQL: **отдельный репозиторий `flexpass-backend`** (его `BACKEND.md`), сайт ходит к нему только через API (серверный режим). Только явный `?api=off` включает снимок JSON из `public/data/` и локальное хранилище (демо-режим). Если API недоступно и демо не выбрано, сайт показывает ошибку и не подменяет данные. Как устроено всё целиком (модель, бэкенд) — `ARCHITECTURE.md` в репозитории `flexpass-backend`.

## Как запустить

Нужен Node.js 22 (или 20.19+). В корне репозитория:

```powershell
npm install
```

```powershell
npm run dev
```

Откройте http://localhost:5173. Правки в `src/` видны сразу, без перезагрузки.

| Команда | Что делает |
|---|---|
| `npm run dev` | Сайт для разработки (http://localhost:5173). |
| `npm test` | Проверки Vitest: цена и правило отмены (`pricing.test.js`), прогноз (`forecast.test.js`), пополнение (`payments.test.js`), карта (`mapLogic.test.js`), три языка и др. |
| `npm run build` | Готовый сайт в `dist/`. |
| `npm run preview` | Открыть собранный `dist/` (http://localhost:4173). |

### Где API

Адрес API сайт берёт по порядку (`src/lib/api.js`):

1. `?api=https://…` в ссылке сайта — браузер запоминает; `?api=off` — демо-режим в этом браузере, `?api=auto` — забыть сохранённый выбор;
2. `VITE_API_URL` в `.env.local` (образец — `.env.example`; после правки перезапустите `npm run dev`);
3. иначе `http://127.0.0.1:8000` — бэкенд на этом же компьютере.

Перед первым показом страницы сайт спрашивает `/api/health` (не дольше 3 секунд). Ответил — серверный режим. Не ответил — показывается ошибка связи, данные демо не подставляются. Для демо откройте ссылку с `?api=off`. Запомненный адрес туннеля не ответил, а другой ответил — сайт берёт тот, что ответил, и забывает старый (у quick tunnel адрес новый при каждом запуске).

Для локальной разработки с туннелем API откройте `http://localhost:5173/?api=https://АДРЕС-ТУННЕЛЯ-БЭКЕНДА` (укажите базовый адрес, без `/api`). Можно также задать `VITE_API_URL=https://АДРЕС-ТУННЕЛЯ-БЭКЕНДА` в `.env.local` и перезапустить Vite.

Бэкенд у себя: в репозитории `flexpass-backend` — `backend\start.cmd` (или `python backend/manage.py serve`), потом здесь `npm run dev`.

Снимок данных для демо-режима (`public/data/*.json`) делает бэкенд: `python backend/manage.py export-static` (кладёт файлы в `../flexpass-frontend/public/data`, если репозитории лежат рядом). Руками эти файлы не правим.

## Что где лежит

```
index.html            оболочка: <div id="root"> и скрипт темы в <head> (тема ставится до React — без мигания)
vite.config.js        base: '/', открывать через туннель (allowedHosts) и настройки Vitest
.env.example          образец .env.local: адрес API (VITE_API_URL)
public/data/*.json    снимок данных для демо-режима; его делает бэкенд (manage.py export-static), руками не править
src/
  main.jsx            точка входа: шрифт, стили, <App />
  App.jsx             маршруты (адреса страниц)
  styles/style.css    весь дизайн: две темы, лаймовый акцент, карточки, кольца загрузки
  lib/                логика без интерфейса (перенесена из старой версии почти без изменений)
  hooks/              хуки: данные, хранилище, часы, тема
  components/         общие компоненты + папка на каждую страницу
  pages/              страницы целиком
```

### Маршруты (`src/App.jsx`)

| Адрес | Страница | Файл |
|---|---|---|
| `#/` | Клиент → «Залы» | `pages/ClientPage.jsx` (`view="gyms"`) |
| `#/visits` | Клиент → «Визиты» | `pages/ClientPage.jsx` (`view="visits"`) |
| `#/profile` | Клиент → «Профиль» (тарифы, «Как зайти в зал») | `pages/ClientPage.jsx` (`view="profile"`) |
| `#/map` | Клиент → «Карта» | `pages/MapPage.jsx` |
| `#/gym/g1` | Зал → «Брони и вход» (`g1` — id зала; `#/gym` откроет свой зал или первый пример) | `pages/GymAdminPage.jsx` |
| `#/gym/g1/ai` | Зал → «Прогноз AI» (старый `#/ai` ведёт сюда) | `pages/GymAdminPage.jsx` (`AiTab`) |
| `#/gym/g1/money` | Зал → «Доход и выплаты» | `pages/GymAdminPage.jsx` |
| `#/gym/g1/settings` | Зал → «Настройки» | `pages/GymAdminPage.jsx` |
| `#/pay/<id>` | Страница оплаты пополнения (тестовый провайдер) | `pages/PayPage.jsx` |
| `#/privacy`, `#/terms` | Конфиденциальность, условия | `pages/LegalPage.jsx` |

После входа видны только адреса своей роли: `Only` в `App.jsx` ведёт клиента с `#/gym` в «Залы», владельца с `#/` — в кабинет.

`#` в адресе: обновление страницы `#/gym/g1` работает на любом простом сервере (`npm run preview`, туннель) — серверу не нужно знать адреса страниц.

### `src/lib/` — логика

| Файл | Что делает |
|---|---|
| `config.js` | Все числа платформы: формула цены, комиссия, правило отмены, тарифы, стартовый баланс, районы и фитнес-профиль. Подписи (классы, виды, тарифы, районы — `districtName`) берутся из словаря при чтении. |
| `pricing.js` | Чистые расчёты: цена по загрузке, доля зала, почему час закрыт, загрузка «сейчас», возврат при отмене (`cancelTerms`), сколько из цены делится (`keptPrice`). Проверяется в `pricing.test.js`. |
| `data.js` | Загрузка данных: сервер — через API (`/api/site`, `/api/places`, `/api/model/<имя>`), демо — снимок `public/data/` (`loadJSON`). `loadSiteData`, `loadAiData` (метрики, прогноз и факт, оценка на месяц), `loadPlaces` (каталог настоящих мест), время в Бишкеке (`bishkekNow`), «демо-день». |
| `forecast.js` | Графики прогноза: дни вперёд (`daysAhead`: 7 дней AI, дальше — оценка), лучшее время (`bestTime`), «угадал» (`shareWithin10`), «9 из 10» (`tenOf`). Проверяется в `forecast.test.js`. |
| `payments.js` | Пополнение: пределы суммы, быстрые суммы, пакеты с бонусом, способы оплаты (`quote`), итог тестовой оплаты (`settle`: только из «ждёт оплаты», повтор не пополняет). Проверяется в `payments.test.js`; сервер проверяет то же сам. |
| `revenue.js` | Деньги зала вперёд: оценка дохода по последним 4 неделям (`revenueOutlook`), пустые часы и сколько на них заработать (`emptyHours`). |
| `store.js` | Хранилище: баланс, тариф, брони, настройки залов, «сейчас в зале». Сервер — бэкенд (`IS_SERVER`), демо — `localStorage`. Функции одни и те же: `book` (возвращает бронь с кодом), `cancel`, `checkIn`, `setPeopleNow`, `saveGymSettings`, пополнение — `createPayment`, `getPayment`, `finishTestPayment`, `payments` (чеки); аккаунт — `user`, `role`, `signIn`, `register`, `withLogin(роль, действие)`… |
| `api.js` | Серверный режим: где API и отвечает ли он (`checkServer()` перед первым показом; `API_BASE`, `IS_SERVER`, `SERVER_DOWN`) и `api(path, {method, body, token})`. Ошибка бэкенда — код (`error`) и числа; текст для человека: по-русски — точный текст сервера, на KY/EN — `err.<код>` из словаря. |
| `format.js` | Форматы: `som` (через `num` и словарь), `pct`, `hh`, `workHours` (часы работы зала «07:00–23:00» — одна функция для карточки, окна зала и кабинета), `shortDate`, `weekday`, уровень загрузки (`loadLevel`, `loadText`), цвета темы для графиков (`COLORS`). |
| `chartTheme.js` | Chart.js: регистрация и цвета текущей темы (`applyChartTheme`). |

### `src/hooks/`

| Хук | Зачем |
|---|---|
| `useStore()` | Компонент перерисуется, когда поменяются брони, баланс, «сейчас в зале» — в этой вкладке, в соседней или на сервере. Возвращает модуль `store`: `store.balance()`, `store.bookings()`… |
| `useLoad(key, fn)` | Загрузить данные один раз на весь сайт: `const { data, error } = useLoad("site", loadSiteData)`. Пока грузится — `data === null`. |
| `useClock()` | Дата, час и минута в Бишкеке, обновляются раз в 30 секунд. |
| `useTheme()` | `"light"` или `"dark"`. Дайте графику `key={theme}` — при смене темы он нарисуется заново в новых цветах. |

### `src/components/` — общие компоненты

| Компонент | Что это |
|---|---|
| `Layout` | Рамка страницы: плашка «демо / сервер», шапка (Клиент · Зал — после входа только свой раздел; тема, язык, «Войти» или имя с меню, «Сбросить демо» — только в демо), окно входа, нижнее меню (`tabs`), заголовок вкладки (`title`, по умолчанию `t("site.title")`). |
| `DemoBanner` | Плашка вверху: откуда данные (синтетика или реальные), сервер или демо, ошибка связи с сервером. |
| `BottomNav` | Меню клиента из 4 вкладок: на телефоне внизу, на ноутбуке сверху. |
| `ThemePicker` | «Как в системе / Светлая / Тёмная». |
| `LangPicker` | «RU \| KY \| EN» в шапке рядом с темой и «Войти». |
| `LoadRing` | Кольцо загрузки с процентом. |
| `Heatmap` | Тепловая карта «дни × часы». |
| `Modal` | Окно на `<dialog>`: `open`, `onClose`. На телефоне — на весь экран, с `className="modal sheet"` — снизу. |
| `Icon` | Иконки: `plus`, `layers`, `ticket`, `map`, `grid`, `user`, `chart`. |
| `FatalError`, `ErrorBoundary` | Понятная ошибка вместо пустого экрана. |

Компоненты одной страницы — в её папке:
- `client/`: `Wallet` (баланс), `Advice` («AI советует»), `Filters`, `GymList`, `GymCard`, `GymModal` (окно зала), `HourChart`, `FreeWindows` (свободные окна недели), `CatalogLink`, `TicketModal` (QR и код), `CancelModal`, `Visits`, `Tariffs`, `TopUpModal` (пополнение), `Receipts` (чеки), `HowToEnter`, `logic.js`;
- `auth/`: `AuthModal` (вход, регистрация, «Забыли пароль?»), `AccountButton`, `AccountCard`, `GymFields`;
- `admin/`: `SideNav`, `ManageCta` («Зарегистрируйте свой зал» вместо действий в примере), `GymProfile` (данные зала владельца), `PeopleNow`, `Kpis`, `TodayChart`, `Bookings` («Пришёл»), `SettingsForm`, `Money`, `Payouts` (CSV), `RevenueForecast` (доход вперёд, пустые часы), `logic.js`;
- `map/`: `GymMap` (react-leaflet), `MapCard` (карточка места или примера), `MapList`, `SortPills`, `mapLogic.js`;
- `ai/`: `Accuracy` (точность простыми словами), `WeekDayHour` («Неделя → день → час», месяц), `ForecastCheck` + `ForecastChart` (прогноз и факт), `PublicCheck` (реальные данные), `AiDetails`, `FeatureImportance`, `Kpi`, `HowItWorks`, `Limits`, `aiFormat.js`.

В `logic.js` каждой папки — расчёты этой страницы без JSX: их проще читать и проверять.

## Три языка: RU · KY · EN (`src/i18n/`)

Своя маленькая система без библиотек.

| Файл | Что это |
|---|---|
| `ru.json`, `ky.json`, `en.json` | Все тексты интерфейса. Ключи одинаковые: `pay.title`, `err.code_wrong`, `day.short.mon`… |
| `index.js` | `t(key, vars)` — текст с подстановками `{name}`; `tp(key, n)` — форма слова по числу («1 визит / 2 визита / 5 визитов»; в словаре — объект `{one, few, many, other}`); `tr(key, vars, tags)` — текст с разметкой `<b>…</b>` и своими тегами (ссылки); `num(n)`, `locale()` — числа и даты по языку; `useT()` — `{ t, lang }`; `setLang("ky")`. |
| `i18n.test.js` | Во всех трёх файлах одинаковые ключи, нет пустых текстов, подстановки `{x}` и теги совпадают с русскими. |

- Язык: `?lang=ky` / `?lang=en` в ссылке (так можно поделиться ссылкой на нужном языке), иначе выбор в шапке → `localStorage.fp_lang`, иначе язык браузера (ky → KY, en → EN, иначе RU). `<html lang>` и описание страницы меняются сами.
- Сменили язык — `App` перерисовывает страницы заново (`key={lang}`), поэтому `t()` можно звать прямо при рисовании. **Не зовите `t()` на верхнем уровне модуля** (константа посчитается один раз на старом языке): храните ключ и зовите `t(KEY)` при рисовании.
- Числа и даты — через `num()` / `locale()`. Браузер не знает `ky-KG` — форматируем как `ru-RU`.
- Сервер отдаёт код ошибки (`error`) и числа; тексты ошибок — в словаре (`err.*`). Письмо с кодом подтверждения сервер пишет сам на языке из запроса (`lang`, `backend/app/notify.py`).
- Названия залов и мест, адреса, часы работы из OSM — данные, их не переводим. Район хранится по-русски (так его знает бэкенд), на экран — `districtName(d)`.
- Новый текст: добавьте ключ во все три файла (тест не даст забыть), в коде — `t("раздел.ключ")`.

## Как добавить экран

Пример: страница «Акции» по адресу `#/promo`.

1. Создайте `src/pages/PromoPage.jsx`:

   ```jsx
   import Layout from "../components/Layout.jsx";
   import FatalError from "../components/FatalError.jsx";
   import { useLoad } from "../hooks/useSiteData.js";
   import { loadSiteData } from "../lib/data.js";
   import { t } from "../i18n/index.js";

   export default function PromoPage() {
     const { data: site, error } = useLoad("site", loadSiteData); // те же данные, что у других страниц
     return (
       <Layout active="client" title={t("promo.tabTitle")} tabs>
         <main className="container">
           <h1>{t("promo.title")}</h1>
           {error && <FatalError error={error} />}
           {site && <p className="muted">{t("promo.count", { n: site.gyms.length })}</p>}
         </main>
       </Layout>
     );
   }
   ```

2. Добавьте ключи `promo.tabTitle`, `promo.title`, `promo.count` в `src/i18n/ru.json`, `ky.json` и `en.json`.
3. В `src/App.jsx` добавьте маршрут: `<Route path="/promo" element={<PromoPage />} />` (и `import PromoPage from "./pages/PromoPage.jsx";`).
4. Ссылка на экран: `<Link to="/promo">{t("promo.title")}</Link>` из `react-router-dom` (не `<a href>` — тогда страница загрузится заново).
5. Нужны брони или баланс — `const store = useStore();`, потом `store.bookings()`. Нужно действие — вызовите функцию `store` (`store.book(...)`), страница перерисуется сама.
6. Стили — в `src/styles/style.css`, через переменные темы (`var(--text)`, `var(--surface)`, `var(--accent)`), чтобы экран работал в обеих темах. Проверьте ширину 375 px (телефон) и 1280 px (ноутбук).

## Правила

- Тексты интерфейса — только через `t()` и словари `src/i18n/*.json` на трёх языках; имена в коде — по-английски; комментарии — по-русски и коротко.
- Логику цены и отмены меняйте в `src/lib/`, а не в компонентах, и запускайте `npm test`.
- Всё смоделированное и синтетическое подписываем на экране как смоделированное. Реальные названия залов — только у партнёров с письменным согласием.
- Никаких настоящих платежей, паролей и личных данных.
