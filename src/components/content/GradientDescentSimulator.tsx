import { translate, type Key } from "../../lib/i18n";
import { iconPaths } from "../../lib/icons";
import { useLocale } from "./useLocale";
import { bindDropdown } from "../../lib/dropdown";
import {
  useId,
  useState,
  useEffect,
  useRef,
  useEffectEvent,
  type CSSProperties,
} from "react";
const objectives = [
  {
    id: "quadratic" as const,
    f: (x: number) => (x * x) / 2,
    g: (x: number) => x,
  },
  {
    id: "steep" as const,
    f: (x: number) => 2 * x * x,
    g: (x: number) => 4 * x,
  },
  {
    id: "doubleWell" as const,
    f: (x: number) => (x * x - 1) ** 2 / 4,
    g: (x: number) => x * (x * x - 1),
  },
];
const limit = 200;
const format = (n: number) => Number(n.toPrecision(4)).toString();
// Keep localized text intact for assistive technology and text selection.
function ObjectiveLabel({ label }: { label: string }) {
  const [name, formula] = label.split(" · ");
  if (!formula) return label;
  const [numerator, denominator] = formula.split("/");
  const [before, after] = numerator.split("x");
  const expression = <>{before}<var>x</var>{after}</>;
  return (
    <>
      {name}{" · "}
      {denominator ? (
        <span className="sim-frac" role="math" aria-label={formula}>
          <span>{expression}</span>
          <span className="sr-only">/</span>
          <span>{denominator}</span>
        </span>
      ) : expression}
    </>
  );
}

export default function GradientDescentSimulator() {
  const locale = useLocale();
  const tLabel = (key: Key) => translate(locale, key);
  const clipId = useId();
  const objectiveId = "objective-" + useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [index, setIndex] = useState(0);
  const [rate, setRate] = useState(0.2);
  const [beta, setBeta] = useState(0);
  const [start, setStart] = useState(2);
  const [path, setPath] = useState([start]);
  const [playing, setPlaying] = useState(false);
  const { f, g } = objectives[index];
  const t = path.length - 1,
    x = path[t],
    dx = x - (path[t - 1] ?? x);
  const diverged = Math.abs(x) > 12;
  const stationary = Math.abs(g(x)) < 0.0001 && Math.abs(beta * dx) < 0.0001;
  const status = diverged
    ? "diverging"
    : stationary
      ? "converged"
      : t >= limit
        ? "limit"
        : t && g(x) * g(path[t - 1]) < 0
          ? "oscillating"
          : t
            ? "running"
            : "ready";
  const done = diverged || stationary || t >= limit;
  function step() {
    setPath([...path, x - rate * g(x) + beta * dx]);
  }
  function reset(value = start) {
    setPlaying(false);
    setPath([value]);
  }
  const chooseObjective = useEffectEvent((value: string) => {
    setIndex(Number(value));
    reset();
  });
  useEffect(() => bindDropdown(trigger.current!, chooseObjective), []);
  useEffect(() => {
    if (!playing) return;
    if (done) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(step, 280);
    return () => clearTimeout(timer);
  }, [playing, path, done]);
  const bound = Math.max(2.25, ...path.map(Math.abs)) * 1.08;
  // Keep the active point in frame without letting the quartic tails flatten the wells.
  const ceiling = index === 2 ? Math.max(0.75, f(x)) : f(bound);
  const X = (v: number) => 260 + (232 * v) / bound,
    Y = (v: number) => 210 - (182 * f(v)) / ceiling;
  const point = (v: number) => X(v) + "," + Y(v);
  const curve = Array.from({ length: 161 }, (_, i) =>
    point(bound * (i / 80 - 1)),
  );
  const peak = Math.max(0.00001, ...path.map(f));
  const tangent = (v: number) => Y(x) - (182 * g(x) * (v - x)) / ceiling;
  const span = bound * 0.18;
  return (
    <section
      className="panel simulator wide-content"
      lang={locale}
      aria-label={tLabel("simulator")}
      data-pagefind-ignore=""
    >
      <div className="objective">
        <label htmlFor={objectiveId}>{tLabel("objective")}</label>
        <button
          type="button"
          className="select-trigger"
          ref={trigger}
          id={objectiveId}
          value={index}
          popoverTarget={objectiveId + "-options"}
          aria-describedby={objectiveId + "-value"}
          aria-haspopup="listbox"
          aria-controls={objectiveId + "-options"}
          aria-expanded="false"
        >
          <span className="select-value" id={objectiveId + "-value"}>
            <ObjectiveLabel label={tLabel(objectives[index].id)} />
          </span>
          <span className="select-chevron">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d={iconPaths.chevron} />
            </svg>
          </span>
        </button>
        <div
          id={objectiveId + "-options"}
          role="listbox"
          popover="auto"
          className="select-panel"
          aria-label={tLabel("objective")}
        >
          {objectives.map((o, i) => (
            <div
              key={o.id}
              role="option"
              tabIndex={-1}
              data-value={i}
              aria-selected={index === i}
            >
              <span><ObjectiveLabel label={tLabel(o.id)} /></span>
              <span className="select-check">
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d={iconPaths.check} />
                </svg>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="controls">
        {[
          {
            id: "rate" as const,
            value: rate,
            min: 0.01,
            max: 1,
            step: 0.01,
            set: setRate,
          },
          {
            id: "beta" as const,
            value: beta,
            min: 0,
            max: 0.95,
            step: 0.05,
            set: setBeta,
          },
          {
            id: "start" as const,
            value: start,
            min: -2.5,
            max: 2.5,
            step: 0.1,
            set: setStart,
          },
        ].map((c) => {
          const fill = Math.min(
            100,
            Math.max(0, ((c.value - c.min) / (c.max - c.min)) * 100),
          );
          return (
            <label key={c.id} className="sim-control">
              <span className="sim-control-label">
                <span>{tLabel(c.id)}</span>{" "}
                <b className="sim-control-val">{c.value}</b>
              </span>
              <input
                className="sim-range"
                type="range"
                min={c.min}
                max={c.max}
                step={c.step}
                value={c.value}
                style={{ "--fill": `${fill}%` } as CSSProperties}
                onChange={(e) => {
                  const v = +e.target.value;
                  c.set(v);
                  reset(c.set === setStart ? v : start);
                }}
              />
            </label>
          );
        })}
      </div>
      <svg
        className="sim-plot"
        viewBox="0 0 520 245"
        role="img"
        aria-label={tLabel("trajectory")}
        fill="none"
        strokeWidth="2"
      >
        <path d="M20 210H500 M260 12V220" stroke="var(--line)" />
        <defs>
          <clipPath id={clipId}>
            <rect x="20" y="10" width="480" height="200" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <polyline points={curve.join(" ")} stroke="var(--muted)" />
          <polyline
            points={path.map(point).join(" ")}
            stroke="var(--accent)"
            strokeDasharray="5 3"
          />
          {path.map((v, i) => (
            <circle key={i} cx={X(v)} cy={Y(v)} r="3" fill="var(--accent)" />
          ))}
          <line
            x1={X(x - span)}
            y1={tangent(x - span)}
            x2={X(x + span)}
            y2={tangent(x + span)}
            stroke="var(--cue)"
            strokeWidth="3"
          />
        </g>
        <circle
          className="sim-halo"
          cx={X(x)}
          cy={Y(x)}
          r="11"
          fill="var(--cue)"
          fillOpacity="0.16"
        />
        <circle
          className="sim-point"
          cx={X(x)}
          cy={Y(x)}
          r="5.5"
          fill="var(--cue)"
          stroke="var(--paper)"
          strokeWidth="1.75"
        />
        <g className="sim-axis-labels">
          <text x="20" y="235" textAnchor="start">
            −{format(bound)}
          </text>
          <text x="260" y="235" textAnchor="middle">
            0
          </text>
          <text x="500" y="235" textAnchor="end">
            {format(bound)}
          </text>
        </g>
      </svg>
      <div className="sim-plot-meta">
        <span className="sim-history-title">{tLabel("history")}</span>
        <span className="sim-peak">{translate(locale, "loss", format(peak))}</span>
      </div>
      <svg
        className="sim-plot sim-history"
        viewBox="0 0 520 96"
        role="img"
        aria-label={tLabel("history")}
        fill="none"
      >
        <path d="M10 5V86H510" fill="none" stroke="var(--line)" />
        <circle
          cx="10"
          cy={86 - (76 * f(path[0])) / peak}
          r="4"
          fill="var(--accent)"
        />
        <polyline
          points={path
            .map((v, i) =>
              [10 + (500 * i) / Math.max(10, t), 86 - (76 * f(v)) / peak].join(
                ",",
              ),
            )
            .join(" ")}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <dl className="sim-metrics">
        {[tLabel("steps"), "xₜ", "f(xₜ)", tLabel("gradient")].map(
          (label, i) => (
            <div key={i}>
              <dt>{label}</dt>
              <dd>{format([t, x, f(x), g(x)][i])}</dd>
            </div>
          ),
        )}
      </dl>
      <div className="actions">
        <button type="button" disabled={done || playing} onClick={step}>
          {tLabel("step")}
        </button>
        <button
          type="button"
          className="sim-primary"
          data-playing={playing ? "true" : "false"}
          disabled={done}
          onClick={() => setPlaying(!playing)}
        >
          {tLabel(playing ? "pause" : "play")}
        </button>
        <button type="button" onClick={() => reset()}>
          {tLabel("reset")}
        </button>
        <strong
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-status={status}
        >
          {tLabel(status)}
        </strong>
      </div>
    </section>
  );
}
