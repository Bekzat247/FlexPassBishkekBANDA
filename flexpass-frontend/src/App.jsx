// Маршруты. HashRouter: адреса вида …/#/gym/g1 — обновление страницы работает на любом простом сервере (npm run preview, туннель).
// Два раздела: «Клиент» («/», «/map», «/visits», «/profile») и «Зал» («/gym/g1», «/gym/g1/ai», …money, …settings).
// Без входа открыто всё (кабинет зала — пример, только просмотр). После входа видны только адреса своей роли:
// клиент на «/gym» попадает в «Залы», владелец зала на «/» — в свой кабинет.
import { useState } from "react";
import { HashRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { useNavigate } from "react-router-dom";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import ClientPage from "./pages/ClientPage.jsx";
import MapPage from "./pages/MapPage.jsx";
import GymAdminPage from "./pages/GymAdminPage.jsx";
import LegalPage from "./pages/LegalPage.jsx";
import PayPage from "./pages/PayPage.jsx";
import IntroPage from "./pages/IntroPage.jsx";
import { useStore } from "./hooks/useStore.js";
import { IS_DEMO, IS_SERVER, SERVER_DOWN } from "./lib/api.js";
import { t, useLang } from "./i18n/index.js";
import { completeIntro, hasCompletedIntro } from "./lib/intro.js";

function BackendUnavailable() {
  const api = SERVER_DOWN || t("fatal.apiMissing");
  return (
    <main className="container">
      <section className="card error-box" role="alert">
        <h1>{t("fatal.loadFailed")}</h1>
        <p>{t("fatal.backendUnavailable", { api })}</p>
        <p>{t("fatal.backendUnavailableHelp", { api })}</p>
        <button className="btn" onClick={() => window.location.reload()}>{t("fatal.reload")}</button>
      </section>
    </main>
  );
}

// Адрес чужой роли → свой раздел
function Only({ role, children }) {
  const store = useStore(); // вошли или вышли — проверяем заново
  const mine = store.role();
  if (mine && mine !== role) return <Navigate to={mine === "gym" ? "/gym" : "/"} replace />;
  return children;
}
const client = (el) => <Only role="client">{el}</Only>;
const gym = (el) => <Only role="gym">{el}</Only>;

function AppRoutes() {
  const { pathname } = useLocation();
  return (
    // Перешли на другую страницу — сообщение об ошибке прошлой страницы исчезает
    <ErrorBoundary resetKey={pathname}>
      <Routes>
        <Route path="/" element={client(<ClientPage view="gyms" />)} />
        <Route path="/visits" element={client(<ClientPage view="visits" />)} />
        <Route path="/profile" element={client(<ClientPage view="profile" />)} />
        <Route path="/map" element={client(<MapPage />)} />
        {/* Страница платёжного провайдера (сейчас тестовая) */}
        <Route path="/pay/:id" element={client(<PayPage />)} />
        <Route path="/gym" element={gym(<GymAdminPage />)} />
        <Route path="/gym/:id" element={gym(<GymAdminPage />)} />
        <Route path="/gym/:id/:tab" element={gym(<GymAdminPage />)} />
        {/* Старые адреса: «AI» теперь — вкладка «Прогноз AI» кабинета зала, «Инвесторам» и «Статистики» больше нет */}
        <Route path="/ai" element={<Navigate to="/gym/example/ai" replace />} />
        <Route path="/privacy" element={<LegalPage kind="privacy" />} />
        <Route path="/terms" element={<LegalPage kind="terms" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ErrorBoundary>
  );
}

function AppShell() {
  const lang = useLang();   // сменили язык — страницы рисуются заново (key), все тексты на новом языке
  const navigate = useNavigate();
  const [introComplete, setIntroComplete] = useState(hasCompletedIntro);
  if (!introComplete) {
    return <IntroPage onFinish={() => {
      completeIntro();
      setIntroComplete(true);
      navigate("/", { replace: true });
    }} />;
  }
  if (!IS_SERVER && !IS_DEMO) return <BackendUnavailable />;
  return <AppRoutes key={lang} />;
}

export default function App() {
  return (
    // future — включаем поведение React Router 7 заранее (и без предупреждений в консоли)
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppShell />
    </HashRouter>
  );
}
