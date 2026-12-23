import { useEffect, useRef, useState } from "react";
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
  const [svg, setSvg] = useState("");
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
            primaryColor: color("soft"),
            primaryBorderColor: color("accent"),
            primaryTextColor: color("ink"),
            lineColor: color(theme === "dark" ? "ink" : "muted"),
            edgeLabelBackground: color("paper"),
            textColor: color("ink"),
            background: color("paper"),
          },
        });
        const result = await mermaid.render("flow" + ++serial, diagram);
        if (active) setSvg(result.svg);
      })
      .catch(() => {
        if (active) setSvg("Diagram unavailable");
      });
    return () => {
      active = false;
    };
  }, [theme, source, responsive, wide]);
  return (
    <figure className="panel">
      <div
        ref={container}
        className="mermaid-view"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
