// Страница «Зал» (кабинет) из 4 вкладок: «Брони и вход» (#/gym/g3), «Прогноз AI» (#/gym/g3/ai),
// «Доход и выплаты» (#/gym/g3/money), «Настройки» (#/gym/g3/settings).
// Без входа (и для клиента) — кабинет зала-примера «только просмотр»: всё видно, а вместо действий —
// «Зарегистрируйте свой зал». Владелец зала видит и меняет только свой зал (в том числе «на проверке»).
import { useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { HOURS, CLASS_NAMES, TYPE_NAMES, districtName } from "../lib/config.js";
import { loadSiteData, loadAiData } from "../lib/data.js";
import { t } from "../i18n/index.js";
import { workHours } from "../lib/format.js";
import * as store from "../lib/store.js";
import { useLoad } from "../hooks/useSiteData.js";
import { useStore } from "../hooks/useStore.js";
import { useClock } from "../hooks/useClock.js";
import Layout from "../components/Layout.jsx";
import FatalError from "../components/FatalError.jsx";
import SideNav, { GYM_TABS } from "../components/admin/SideNav.jsx";
import PeopleNow from "../components/admin/PeopleNow.jsx";
import Kpis from "../components/admin/Kpis.jsx";
import TodayChart from "../components/admin/TodayChart.jsx";
import Bookings from "../components/admin/Bookings.jsx";
import SettingsForm from "../components/admin/SettingsForm.jsx";
import Money from "../components/admin/Money.jsx";
import Payouts from "../components/admin/Payouts.jsx";
import GymProfile from "../components/admin/GymProfile.jsx";
import RevenueForecast from "../components/admin/RevenueForecast.jsx";
import AccountCard from "../components/auth/AccountCard.jsx";
import Accuracy from "../components/ai/Accuracy.jsx";
import WeekDayHour from "../components/ai/WeekDayHour.jsx";
import ForecastCheck from "../components/ai/ForecastCheck.jsx";
import AiDetails from "../components/ai/AiDetails.jsx";
import { moneyVisits } from "../components/admin/logic.js";

const TITLE = "admin.pageTitle"; // ключ заголовка вкладки браузера

export default function GymAdminPage() {
  const store = useStore(); // вошли или вышли — кабинет меняется
  const title = t(TITLE);
  const { data: site, error } = useLoad(store.siteKey(), loadSiteData);
  const { id, tab = "" } = useParams();
  const navigate = useNavigate();
  const own = store.role() === "gym" ? store.myGym() : null;
  // Какие залы можно открыть: владелец — только свой, остальные — залы-примеры (только просмотр)
  const gyms = !site ? [] : own ? site.gyms.filter((g) => g.id === own.id) : site.gyms.filter((g) => g.is_demo !== false);
  const gym = gyms.find((g) => g.id === id);

  // «/gym» без зала, чужой или неизвестный зал — открываем свой (или первый пример), без новой записи в истории
  const knownTab = GYM_TABS.some(([tabId]) => tabId === tab);
  useEffect(() => {
    if (site && !gym && gyms.length) navigate(`/gym/${gyms[0].id}${knownTab && tab ? `/${tab}` : ""}`, { replace: true });
    else if (gym && !knownTab) navigate(`/gym/${gym.id}`, { replace: true });
  }, [site, gym, gyms, navigate, tab, knownTab]);
  useEffect(() => { if (gym) store.watchGym(gym.id); }, [gym, store]);

  if (error) {
    return (
      <Layout active="gym" title={title}>
        <div className="dash"><main className="dash-main"><FatalError error={error} /></main></div>
      </Layout>
    );
  }
  if (site && own && !gyms.length) {
    return (
      <Layout active="gym" title={title}>
        <main className="container"><section className="card"><h2>{t("admin.notFound.title")}</h2>
          <p className="muted small">{t("admin.notFound.text")}</p></section>
        <AccountCard /></main>
      </Layout>
    );
  }
  if (!site || !gym) return <Layout active="gym" title={title} />; // данные грузятся или меняем адрес

  return (
    <Layout banner={{ source: site.forecast.source, isDemoDay: site.isDemoDay, today: site.today }} active="gym" title={title}>
      <div className="dash">
        {/* Зал запоминается в адресе; replace — как раньше, без новой записи в истории */}
        <SideNav gyms={gyms} gymId={gym.id} own={Boolean(own)} tab={tab}
          onSelect={(gymId) => navigate(`/gym/${gymId}${tab ? `/${tab}` : ""}`, { replace: true })} />
        {/* key: другой зал — все поля и сообщения начинаются заново */}
        <Dashboard key={gym.id} site={site} gym={gym} tab={tab} canManage={store.canManage(gym.id)} />
      </div>
    </Layout>
  );
}

// Всё про один зал
function Dashboard({ site, gym, tab, canManage }) {
  const clock = useClock(); // раз в 30 секунд: «N мин назад», текущий час, «не пришёл»

  const forecastOf = (day) => site.forecast.gyms[gym.id][day];
  const todayPreds = forecastOf(site.today).load_pred;
  const predNow = HOURS.includes(clock.hour) ? todayPreds[HOURS.indexOf(clock.hour)] : 0;
  const statusOf = (b) => store.statusOf(b, site.today, clock.hour); // с учётом «не пришёл»
  const settings = store.gymSettings(gym);

  // Деньги: визиты «Пришёл», неявки и поздние отмены — за сегодня и за этот месяц
  const visits = moneyVisits(gym.id, statusOf);
  const today = visits.filter((v) => v.date === clock.date);
  const month = visits.filter((v) => v.date.slice(0, 7) === clock.date.slice(0, 7));

  const hours = workHours(gym);
  // На вкладке «Брони и вход» — сразу к делу; прокрутка наверх при смене вкладки
  useEffect(() => { window.scrollTo(0, 0); }, [tab]);
  const info = t("admin.info", {
    district: districtName(gym.district), cls: CLASS_NAMES[gym.class], type: TYPE_NAMES[gym.type], capacity: gym.capacity, hours,
  });

  return (
    <main className="dash-main">
      <div className="dash-title" id="secOverview">
        <div>
          <h1 id="gymName" style={{ fontSize: 32 }}>{gym.name}</h1>
          <div id="gymInfo" className="muted small">{info}</div>
          {gym.forecast_from && (
            <div className="muted small">{t("admin.forecastFrom", { name: gym.forecast_from.name })}</div>
          )}
        </div>
      </div>

      {!canManage && <PreviewBanner />}
      {canManage && gym.status === "pending" && (
        <section className="card notice">
          <h2>{t("admin.pending.title")}</h2>
          <p className="small">{t("admin.pending.text")}</p>
        </section>
      )}

      {tab === "" && (
        <>
          <section className="kpis">
            <PeopleNow gym={gym} clock={clock} predNow={predNow} canManage={canManage} />
            <Kpis site={site} gym={gym} statusOf={statusOf} today={today} month={month} />
          </section>
          <div className="grid two">
            <Bookings site={site} gym={gym} statusOf={statusOf} canManage={canManage} />
            <TodayChart site={site} gym={gym} clock={clock} settings={settings} />
          </div>
        </>
      )}
      {tab === "ai" && <AiTab site={site} gym={gym} clock={clock} settings={settings} />}
      {tab === "money" && (
        <>
          <RevenueForecast site={site} gym={gym} settings={settings} clock={clock} />
          <Money month={month} />
          <Payouts site={site} gym={gym} statusOf={statusOf} />
        </>
      )}
      {tab === "settings" && (
        <>
          <SettingsForm gym={gym} canManage={canManage} />
          {canManage && store.IS_SERVER && <GymProfile gym={gym} />}
          {canManage && <AccountCard />}
        </>
      )}
    </main>
  );
}

// «Прогноз AI»: точность простыми словами, неделя → день → час (и месяц), проверка «прогноз и факт», подробности
function AiTab({ site, gym, clock, settings }) {
  const { data: ai, error } = useLoad("ai", loadAiData);
  if (error) return <FatalError error={error} />;
  if (!ai) return <p className="muted">{t("admin.aiLoading")}</p>;
  return (
    <>
      <Accuracy ai={ai} gym={gym} />
      <section className="card" id="aiWeek">
        <WeekDayHour site={site} estimate={ai.estimate} metrics={ai.metrics} gym={gym} closed={settings.closed_hours} clock={clock} />
      </section>
      <ForecastCheck ai={ai} gym={gym} />
      <AiDetails ai={ai} />
    </>
  );
}

// Плашка кабинета-примера: что это и как получить свой кабинет
function PreviewBanner() {
  const gymOwner = store.role() === "gym";
  return (
    <section className="card notice" id="previewBanner">
      <h2>{t("admin.preview.title")}</h2>
      <p className="small">{t("admin.preview.text")}</p>
      {!gymOwner && (
        <div className="row" style={{ flexWrap: "wrap", marginTop: 8 }}>
          <button className="btn" onClick={() => store.askLogin("gym", null, "gym")}>{t("admin.preview.register")}</button>
          <button className="btn ghost" onClick={() => store.askLogin("gym", null, "login")}>{t("admin.preview.login")}</button>
        </div>
      )}
    </section>
  );
}
