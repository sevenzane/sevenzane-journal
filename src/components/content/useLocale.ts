import { useSyncExternalStore } from "react";
import { currentLocale, type Locale } from "../../lib/i18n";
function subscribe(notify: () => void) {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-lang"],
  });
  return () => observer.disconnect();
}
// Match the English static HTML during hydration, then read the active preference.
export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, currentLocale, () => "en" as const);
}
