import { useEffect, useId, useRef, useState } from "react";
import { translate } from "../../lib/i18n";
import { useLocale } from "./useLocale";
import FigureMessage from "./FigureMessage";
import { useTheme } from "./useTheme";
import mermaid from "mermaid";
let serial = 0;
let queue = Promise.resolve();
export default function MermaidDiagram({
  responsive = false,
  source,
  caption,
}: {
  responsive?: boolean;
  source: string;
  caption: string;
}) {
  const captionId = "diagram-" + useId();
  const locale = useLocale();
  const theme = useTheme();
  const container = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState<boolean | undefined>();
  useEffect(() => {
    if (!responsive) return;
    const observer = new ResizeObserver(([entry]) =>
      setWide(entry.contentRect.width >= 600),
    );
    observer.observe(container.current!);
    return () => observer.disconnect();
  }, [responsive]);
  const [svg, setSvg] = useState<string | null>("");
  useEffect(() => {
    if (!theme || (responsive && wide === undefined)) return;
    const horizontal = responsive && wide;
    const diagram = horizontal
      ? source.replace(/^flowchart TD\b/, "flowchart LR")
      : source;
    let active = true;
    // Mermaid configuration is shared, so keep initialization and rendering together.
    queue = queue
      .then(async () => {
        if (!active) return;
        const css = getComputedStyle(document.documentElement);
        const color = (name: string) =>
          css.getPropertyValue("--" + name).trim();
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "base",
          flowchart: {
            minNodeWidth: 0,
            rankSpacing: horizontal ? 22 : 28,
            padding: horizontal ? 6 : 10,
            wrappingWidth: horizontal ? 85 : 130,
          },
          themeVariables: {
            darkMode: theme === "dark",
            primaryColor: color("surface-subtle"),
            primaryBorderColor: color("border-control"),
            primaryTextColor: color("ink"),
            lineColor: color(theme === "dark" ? "ink" : "muted"),
            edgeLabelBackground: color("paper"),
            textColor: color("ink"),
            background: color("paper"),
          },
        });
        const result = await mermaid.render("flow" + ++serial, diagram);
        if (active)
          // Mermaid emits its own role="img" without a name. The wrapper
          // carries the accessible role, label and caption, so the inner
          // SVG stays presentational instead of a second unnamed image.
          setSvg(result.svg.replace(/^<svg\s/, '<svg aria-hidden="true" '));
      })
      .catch(() => {
        if (active) setSvg(null);
      });
    return () => {
      active = false;
    };
  }, [theme, source, responsive, wide]);
  return (
    <figure className="panel diagram-frame wide-content">
      <div
        ref={container}
        className="mermaid-view"
        data-responsive={responsive}
        role="img"
        aria-label={translate(
          locale,
          svg === null ? "diagramUnavailable" : "diagram",
        )}
        aria-describedby={captionId}
        aria-busy={svg === ""}
      >
        {svg ? (
          <div dangerouslySetInnerHTML={{ __html: svg }} />
        ) : (
          <FigureMessage
            text={svg === null ? "diagramUnavailable" : "loadingDiagram"}
          />
        )}
      </div>
      <figcaption id={captionId}>{caption}</figcaption>
    </figure>
  );
}
