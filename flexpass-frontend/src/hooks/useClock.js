// Дата и час в Бишкеке, обновляются раз в 30 секунд: «N мин назад», текущий час, «не пришёл».
import { useEffect, useState } from "react";
import { bishkekNow } from "../lib/data.js";

export function useClock(everyMs = 30 * 1000) {
  const [clock, setClock] = useState(() => bishkekNow());
  useEffect(() => {
    const id = setInterval(() => setClock(bishkekNow()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return clock;
}
