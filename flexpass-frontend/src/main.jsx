// Точка входа: шрифт, общие стили и роутер.
import React from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/manrope/400.css";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/800.css";
import "leaflet/dist/leaflet.css"; // до style.css: наши стили карты (кнопки, подпись, фон) должны быть главнее
import "./styles/style.css";
import App from "./App.jsx";
import { checkServer } from "./lib/api.js";

// Сначала узнаём, отвечает ли сервер FlexPass (не дольше 3 секунд), потом рисуем серверный или явный демо-режим
checkServer().finally(() => {
  createRoot(document.getElementById("root")).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});
