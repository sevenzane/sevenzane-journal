import { useRef, useEffect, useId, useState } from "react";
import { init, use } from "echarts/core";
import { LineChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import FigureMessage from "./FigureMessage";
import { useTheme } from "./useTheme";
use([LineChart, GridComponent, TooltipComponent, CanvasRenderer]);
interface Props {
  labels: string[];
  values: number[];
  caption: string;
}
export default function Chart({ labels, values, caption }: Props) {
  const captionId = "chart-" + useId();
  const [ready, setReady] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const theme = useTheme();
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
  }, [theme, labels, values]);
  return (
    <figure className="panel">
      <div
        className="chart"
        role="img"
        aria-busy={!ready}
        aria-describedby={captionId}
        aria-label={labels.map((l, i) => l + " " + values[i]).join(", ")}
      >
        <div className="chart-canvas" ref={ref} />
        {!ready && <FigureMessage text="loadingChart" />}
      </div>
      <figcaption id={captionId}>{caption}</figcaption>
    </figure>
  );
}
