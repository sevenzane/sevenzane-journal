import { useEffect, useState } from "react";
export function useTheme() {
  const [theme, setTheme] = useState("");
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setTheme(root.dataset.theme!);
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    sync();
    return () => observer.disconnect();
  }, []);
  return theme;
}
