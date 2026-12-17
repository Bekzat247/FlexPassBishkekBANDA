// Загрузка JSON-файлов один раз на весь сайт: страницы переключаются без новой загрузки.
// load — функция, которая возвращает Promise (например, loadSiteData из lib/data.js).
// Результат: { data, error } — пока грузится, data = null.
import { useEffect, useState } from "react";

const cache = new Map(); // ключ → Promise

export function useLoad(key, load) {
  const [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    let alive = true;
    if (!cache.has(key)) cache.set(key, load());
    cache.get(key).then(
      (data) => alive && setState({ data, error: null }),
      (error) => {
        cache.delete(key); // при следующем заходе попробуем ещё раз
        if (alive) setState({ data: null, error });
      },
    );
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}
