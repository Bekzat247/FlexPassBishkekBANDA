// Подписка компонента на хранилище: брони, баланс, «сейчас в зале» поменялись
// (в этой вкладке, в другой вкладке или на сервере) — компонент перерисуется.
// Читать данные — прямо из store: store.balance(), store.bookings() и т.д.
import { useEffect, useState } from "react";
import * as store from "../lib/store.js";

export function useStore() {
  const [, setVersion] = useState(0);
  useEffect(() => store.onChange(() => setVersion((v) => v + 1)), []);
  return store;
}
