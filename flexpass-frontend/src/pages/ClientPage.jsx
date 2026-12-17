// Страница «Клиент», устроена как мобильный банк. Вкладки «Залы» (/), «Визиты» (/visits), «Профиль» (/profile) —
// это одна страница, view говорит, какие блоки показать. «Карта» — страница /map.
// Перерисовка: раз в 30 секунд (время идёт: «N мин назад», текущий час) и при любом изменении броней,
// баланса, «сейчас в зале» — в том числе из вкладки «Зал».
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Layout from "../components/Layout.jsx";
import FatalError from "../components/FatalError.jsx";
import Wallet from "../components/client/Wallet.jsx";
import Advice from "../components/client/Advice.jsx";
import Filters from "../components/client/Filters.jsx";
import GymList from "../components/client/GymList.jsx";
import Visits from "../components/client/Visits.jsx";
import FreeWindows from "../components/client/FreeWindows.jsx";
import CatalogLink from "../components/client/CatalogLink.jsx";
import Tariffs from "../components/client/Tariffs.jsx";
import Receipts from "../components/client/Receipts.jsx";
import TopUpModal from "../components/client/TopUpModal.jsx";
import HowToEnter from "../components/client/HowToEnter.jsx";
import GymModal from "../components/client/GymModal.jsx";
import AccountCard from "../components/auth/AccountCard.jsx";
import IntroReplay from "../components/IntroReplay.jsx";
import TicketModal from "../components/client/TicketModal.jsx";
import CancelModal from "../components/client/CancelModal.jsx";
import { clientLogic } from "../components/client/logic.js";
import { useLoad } from "../hooks/useSiteData.js";
import { useClock } from "../hooks/useClock.js";
import { useStore } from "../hooks/useStore.js";
import { loadSiteData, loadAiData } from "../lib/data.js";
import { HOURS } from "../lib/config.js";

const START_FILTERS = { district: "", class: "", category: "", sort: "cheap" };

// Окно зала без дня — сегодня, а если сегодня часов уже не осталось — завтра
const firstDay = (site, clock) => (HOURS.some((h) => h >= clock.hour) || !site.tomorrow ? site.today : site.tomorrow);

export default function ClientPage({ view }) {
  const store = useStore();   // перерисовать страницу, когда меняются брони, баланс, «сейчас в зале», вход
  const { data: site, error } = useLoad(store.siteKey(), loadSiteData); // после входа — список залов заново
  const ai = useLoad("ai", loadAiData).data; // оценка на месяц и точность — для графика в окне зала (может быть null)
  const clock = useClock();   // дата, час и минута в Бишкеке, обновляются раз в 30 секунд
  const [filters, setFilters] = useState(START_FILTERS);
  const [gymTarget, setGymTarget] = useState(null);   // окно зала: { gymId, day, hour } или null
  const [ticket, setTicket] = useState(null);         // билет с QR: бронь или null
  const [cancelCode, setCancelCode] = useState(null); // окно отмены: код брони или null
  const [topUp, setTopUp] = useState(null);           // окно «Пополнить»: { tariff } или null
  const [params, setParams] = useSearchParams();      // #/?gym=g1 — открыть окно зала (с карты)

  // Другая вкладка — начинаем сверху
  useEffect(() => { window.scrollTo(0, 0); }, [view]);

  // Пришли с карты: открыть окно этого зала, адрес — снова просто «Залы»
  const askedGym = params.get("gym");
  useEffect(() => {
    if (!askedGym || !site) return;
    if (site.gyms.some((g) => g.id === askedGym)) setGymTarget({ gymId: askedGym, day: firstDay(site, clock), hour: null });
    setParams({}, { replace: true });
  }, [askedGym, site, clock, setParams]);

  if (error) {
    return <Layout active="client" tabs><main className="container"><FatalError error={error} /></main></Layout>;
  }
  if (!site) return <Layout active="client" tabs><main className="container" /></Layout>; // данные ещё грузятся

  const page = clientLogic(site, clock);
  const shown = (...views) => views.includes(view); // виден ли блок на этой вкладке

  // Открыть окно зала
  function openGym(gymId, day = null, hour = null) {
    setGymTarget({ gymId, day: day || firstDay(site, clock), hour });
  }

  return (
    <Layout banner={{ source: site.forecast.source, isDemoDay: site.isDemoDay, today: site.today }} active="client" tabs>
      <main className="container">
        {shown("gyms", "profile") && <Wallet page={page} onTopUp={() => setTopUp({ tariff: null })} />}
        {shown("gyms") && (
          <>
            <Advice page={page} filters={filters} onOpen={openGym} />
            <Filters gyms={site.gyms} filters={filters} onChange={setFilters} />
            <GymList page={page} filters={filters} onOpen={openGym} />
            <FreeWindows page={page} onOpen={openGym} />
            <CatalogLink />
          </>
        )}
        {shown("visits") && <Visits page={page} onQr={setTicket} onCancel={setCancelCode} />}
        {shown("profile") && <Tariffs page={page} onBuy={(tariff) => setTopUp({ tariff })} />}
        {shown("profile") && <Receipts />}
        {shown("profile") && <AccountCard />}
        {shown("profile") && <HowToEnter />}
        {shown("profile") && <IntroReplay />}
      </main>

      <GymModal page={page} ai={ai} target={gymTarget} onClose={() => setGymTarget(null)}
        onBooked={(booking) => { setGymTarget(null); setTicket(booking); }} />
      <TicketModal page={page} booking={ticket} onClose={() => setTicket(null)} />
      <CancelModal page={page} code={cancelCode} onClose={() => setCancelCode(null)} />
      <TopUpModal start={topUp} onClose={() => setTopUp(null)} />
    </Layout>
  );
}
