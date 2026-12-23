import { translate, ui } from "../../lib/i18n";
import { useLocale } from "./useLocale";

export default function FigureMessage({
  text,
}: {
  text: "loadingDiagram" | "loadingChart" | "diagramUnavailable";
}) {
  const locale = useLocale();
  return (
    <span className="figure-message" data-pagefind-ignore="">
      <span lang={locale}>{translate(locale, text)}</span>
      {/* Before a visible island hydrates, its server locale is English. */}
      {locale === "en" && <span lang="zh-CN">{ui[text].zh}</span>}
    </span>
  );
}
