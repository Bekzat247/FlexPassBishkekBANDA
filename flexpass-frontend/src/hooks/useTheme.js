// Текущая тема («light» или «dark»). Меняется — графики и карта перерисовываются:
// используйте её как key у графика, тогда он создаётся заново с цветами новой темы.
import { useEffect, useState } from "react";

const current = () => document.documentElement.dataset.theme || "dark";

export function useTheme() {
  const [theme, setTheme] = useState(current);
  useEffect(() => {
    const update = () => setTheme(current());
    window.addEventListener("fp-theme", update); // событие из скрипта темы в index.html
    return () => window.removeEventListener("fp-theme", update);
  }, []);
  return theme;
}
