import { useRef, useEffect, useId, useState } from "react";
import { init, use } from "echarts/core";
import { LineChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import FigureMessage from "./FigureMessage";
import { useTheme } from "./useTheme";
use([LineChart, GridComponent, TooltipComponent, CanvasRenderer]);
type Format = "raw" | "percent" | "fixed";
interface Props {
  labels: string[];
  values: number[];
  caption: string;
  seriesName?: string;
  xPrefix?: string;
  unit?: string;
  format?: Format;
  decimals?: number;
}
// Tooltip text only: the plotted series keeps the authored numbers.
function formatValue(value: number, format: Format, decimals: number) {
  if (format === "raw") return String(value);
  const scaled = format === "percent" ? value * 100 : value;
  const text = scaled
    .toFixed(decimals)
    .replace(/(\.\d*?[1-9])0+$/, "$1")
    .replace(/\.0+$/, "");
  return format === "percent" ? text + "%" : text;
}
function pointText(
  label: string,
  value: number,
  { xPrefix = "", unit = "", format = "raw", decimals = 1 }: Omit<Props, "labels" | "values" | "caption">,
) {
  const quantity = formatValue(value, format, decimals) + (unit ? " " + unit : "");
  return (xPrefix + label) + " · " + quantity;
}
export default function Chart({
  labels,
  values,
  caption,
  seriesName,
  xPrefix,
  unit,
  format,
  decimals,
}: Props) {
  const captionId = "chart-" + useId();
  const [ready, setReady] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const theme = useTheme();
  const options = { xPrefix, unit, format, decimals };
  useEffect(() => {
    if (!theme) return;
    const node = ref.current!;
    const css = getComputedStyle(node);
    const color = (key: string) => css.getPropertyValue("--" + key).trim();
    const chart = init(node);
    const axisLabel = { color: color("muted") };
    chart.setOption({
      color: [color("accent")],
      animation: false,
      tooltip: {
        trigger: "axis",
        confine: true,
        className: "chart-tooltip",
        backgroundColor: color("paper"),
        borderColor: color("line"),
        textStyle: { color: color("ink") },
        formatter: (params: unknown) => {
          const point = (Array.isArray(params) ? params[0] : params) as
            | { axisValueLabel?: string; name?: string; value?: unknown }
            | undefined;
          if (!point) return "";
          const raw = Array.isArray(point.value) ? point.value[0] : point.value;
          return pointText(
            String(point.axisValueLabel ?? point.name ?? ""),
            Number(raw),
            options,
          );
        },
      },
      grid: { top: 22, left: 46, right: 24, bottom: 36 },
      xAxis: { type: "category", data: labels, axisLabel },
      yAxis: {
        type: "value",
        axisLabel,
        splitLine: { lineStyle: { color: color("line") } },
      },
      series: [
        {
          type: "line",
          name: seriesName,
          data: values,
          symbolSize: 7,
          showAllSymbol: true,
          areaStyle: { opacity: 0.09 },
        },
      ],
    });
    setReady(true);
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(node);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [theme, labels, values, seriesName, xPrefix, unit, format, decimals]);
  const points = labels.map((label, i) => pointText(label, values[i], options));
  return (
    <figure className="panel">
      <div
        className="chart"
        role="img"
        aria-busy={!ready}
        aria-describedby={captionId}
        aria-label={
          (seriesName ? seriesName + ": " : "") + points.join(", ")
        }
      >
        <div className="chart-canvas" ref={ref} />
        {!ready && <FigureMessage text="loadingChart" />}
      </div>
      <figcaption id={captionId}>{caption}</figcaption>
    </figure>
  );
}
