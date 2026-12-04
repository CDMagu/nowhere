import { MetricInfo } from "./MetricInfo";
import {
  useMeasurements,
  convertedMeasurement,
  measurementUnit,
} from "./measurements";
import { useReducedMotion } from "./motion";
import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Activity, Dashboard } from "./types";
import { csvCell, dateLabel, distance, duration, fmt } from "./utils";

const metrics = [
  { key: "distance_meters", label: "Distance", unit: "km", kind: "activity" },
  { key: "duration_seconds", label: "Duration", unit: "min", kind: "activity" },
  {
    key: "pace_seconds_km",
    label: "Running pace",
    unit: "min/km",
    kind: "running",
  },
  { key: "avg_hr_bpm", label: "Heart rate", unit: "bpm", kind: "activity" },
  {
    key: "avg_cadence",
    label: "Cadence",
    unit: "recorded steps/min",
    kind: "running",
  },
  {
    key: "avg_power_watts",
    label: "Running power",
    unit: "W",
    kind: "running",
  },
  {
    key: "training_load",
    label: "Recorded training load",
    unit: "load",
    kind: "activity",
  },
  {
    key: "elevation_gain_meters",
    label: "Elevation gain",
    unit: "m",
    kind: "activity",
  },
  {
    key: "max_hr_bpm",
    label: "Maximum heart rate",
    unit: "bpm",
    kind: "activity",
  },
  {
    key: "max_speed_mps",
    label: "Maximum speed",
    unit: "m/s",
    kind: "activity",
  },
  {
    key: "calories",
    label: "Recorded calories",
    unit: "kcal",
    kind: "activity",
  },
  {
    key: "training_effect",
    label: "Aerobic training effect",
    unit: "/5",
    kind: "activity",
  },
  {
    key: "anaerobic_training_effect",
    label: "Anaerobic training effect",
    unit: "/5",
    kind: "activity",
  },
  {
    key: "avg_stride_length_cm",
    label: "Stride length",
    unit: "cm",
    kind: "running",
  },
  {
    key: "avg_ground_contact_time_ms",
    label: "Ground contact time",
    unit: "ms",
    kind: "running",
  },
  {
    key: "avg_vertical_oscillation_cm",
    label: "Vertical oscillation",
    unit: "cm",
    kind: "running",
  },
  { key: "sleep_score", label: "Sleep score", unit: "/100", kind: "health" },
  {
    key: "body_battery_current",
    label: "Body Battery",
    unit: "/100",
    kind: "health",
  },
  {
    key: "avg_stress_level",
    label: "Daily stress",
    unit: "/100",
    kind: "health",
  },
  { key: "total_steps", label: "Daily steps", unit: "steps", kind: "health" },
  { key: "sleep_seconds", label: "Sleep", unit: "h", kind: "health" },
  {
    key: "avg_overnight_hrv",
    label: "Overnight HRV",
    unit: "ms",
    kind: "health",
  },
  {
    key: "resting_heart_rate_bpm",
    label: "Resting heart rate",
    unit: "bpm",
    kind: "health",
  },
  {
    key: "readiness_score",
    label: "Training readiness",
    unit: "/100",
    kind: "health",
  },
  { key: "weight_kg", label: "Weight", unit: "kg", kind: "health" },
];
const defaults = [
  "distance_meters",
  "pace_seconds_km",
  "avg_hr_bpm",
  "training_load",
  "sleep_seconds",
  "avg_overnight_hrv",
];
const valid = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;
function saved<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") || fallback;
  } catch {
    return fallback;
  }
}
const tooltip = {
  background: "var(--surface)",
  color: "var(--text)",
  border: "1px solid var(--line)",
  borderRadius: 12,
};
const axis = { fontSize: 12, fill: "var(--muted)" };
function correlation(pairs: { x: number; y: number }[]) {
  if (pairs.length < 5) return null;
  const mx = pairs.reduce((s, p) => s + p.x, 0) / pairs.length,
    my = pairs.reduce((s, p) => s + p.y, 0) / pairs.length;
  const numerator = pairs.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0);
  const denominator = Math.sqrt(
    pairs.reduce((s, p) => s + (p.x - mx) ** 2, 0) *
      pairs.reduce((s, p) => s + (p.y - my) ** 2, 0),
  );
  return denominator ? numerator / denominator : null;
}
function ChartTable({
  rows,
  headings,
}: {
  rows: (string | number)[][];
  headings: string[];
}) {
  return (
    <details className="chart-data">
      <summary>View chart data</summary>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {headings.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((v, j) => (
                  <td key={j}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
export default function Analysis({
  data,
  imperial,
}: {
  data: Dashboard;
  imperial: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const measurementPrefs = useMeasurements();
  const [selected, setSelected] = useState<string[]>(() => {
    const v = saved<unknown>("nowhere-analysis-metrics", defaults);
    return Array.isArray(v)
      ? v.filter(
          (x) => typeof x === "string" && metrics.some((m) => m.key === x),
        )
      : defaults;
  });
  const [sports, setSports] = useState<string[]>(() => {
    const v = saved<unknown>("nowhere-analysis-sports", [
      "running",
      "football",
    ]);
    return Array.isArray(v)
      ? v.filter((x) => ["running", "football", "other"].includes(x))
      : ["running", "football"];
  });
  const [excluded, setExcluded] = useState<string[]>(() => {
    const v = saved<unknown>(`nowhere-analysis-excluded-${data.source}`, []);
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  });
  const [minimum, setMinimum] = useState(0);
  const activities = useMemo(
    () =>
      data.activities
        .filter(
          (a) =>
            sports.includes(a.sport) &&
            !excluded.includes(a.id) &&
            (minimum === 0 ||
              (valid(a.duration_seconds) &&
                a.duration_seconds >= minimum * 60)),
        )
        .sort((a, b) => a.start_time.localeCompare(b.start_time)),
    [data, sports, excluded, minimum],
  );
  function toggle(
    key: string,
    list: string[],
    setter: (v: string[]) => void,
    storage: string,
  ) {
    const next = list.includes(key)
      ? list.filter((x) => x !== key)
      : [...list, key];
    setter(next);
    localStorage.setItem(storage, JSON.stringify(next));
  }
  const kmFactor = imperial ? 1 / 1.609344 : 1;
  const unit = imperial ? "mi" : "km";
  function converted(key: string, value: number) {
    if (key === "distance_meters") return (value / 1000) * kmFactor;
    if (key === "duration_seconds") return value / 60;
    if (key === "sleep_seconds") return value / 3600;
    if (key === "pace_seconds_km") return value / 60 / kmFactor;
    return convertedMeasurement(key, value, measurementPrefs);
  }
  function metricUnit(key: string, fallback: string) {
    if (key === "distance_meters") return unit;
    if (key === "pace_seconds_km") return `min/${unit}`;
    return measurementUnit(key, fallback, measurementPrefs);
  }
  const totalDistance = activities
    .filter((a) => valid(a.distance_meters))
    .reduce((s, a) => s + (a.distance_meters || 0), 0);
  const totalDuration = activities
    .filter((a) => valid(a.duration_seconds))
    .reduce((s, a) => s + (a.duration_seconds || 0), 0);
  const days =
    Math.round((Date.parse(data.end) - Date.parse(data.start)) / 86400000) + 1;
  const daily = new Map<
    string,
    {
      date: string;
      distance: number;
      distanceRecords: number;
      cumulative: number;
      sessions: number;
      minutes: number;
    }
  >();
  for (const a of activities) {
    const day = a.start_time.slice(0, 10);
    const row = daily.get(day) || {
      date: day,
      distance: 0,
      distanceRecords: 0,
      cumulative: 0,
      sessions: 0,
      minutes: 0,
    };
    if (valid(a.distance_meters)) {
      row.distance += (a.distance_meters / 1000) * kmFactor;
      row.distanceRecords++;
    }
    row.minutes += (a.duration_seconds || 0) / 60;
    row.sessions++;
    daily.set(day, row);
  }
  let cumulative = 0;
  const timeline = [...daily.values()]
    .filter((r) => r.distanceRecords > 0)
    .map((r) => ({
      ...r,
      cumulative: (cumulative += r.distance),
    }));
  const pairs = activities
    .filter(
      (a) =>
        a.sport === "running" &&
        valid(a.pace_seconds_km) &&
        valid(a.avg_hr_bpm),
    )
    .map((a) => ({
      x: converted("pace_seconds_km", a.pace_seconds_km!),
      y: a.avg_hr_bpm!,
      name: a.name,
    }));
  const r = correlation(pairs);
  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(
    (day) => ({ day, sessions: 0, minutes: 0 }),
  );
  for (const a of activities) {
    const weekday =
      (new Date(`${a.start_time.slice(0, 10)}T12:00:00Z`).getUTCDay() + 6) % 7;
    if (!Number.isFinite(weekday)) continue;
    weekdays[weekday].sessions++;
    weekdays[weekday].minutes += (a.duration_seconds || 0) / 60;
  }
  const longest = [...activities]
    .filter((a) => valid(a.distance_meters))
    .sort((a, b) => (b.distance_meters || 0) - (a.distance_meters || 0))[0];
  function download() {
    const chosen = metrics.filter((m) => selected.includes(m.key));
    const lines = [
      [
        "Record",
        "Date",
        "Sport",
        ...chosen.map((m) => `${m.label} (${metricUnit(m.key, m.unit)})`),
      ],
      ...activities.map((a) => [
        a.name,
        a.start_time,
        a.sport,
        ...chosen.map((m) =>
          m.kind === "health" || (m.kind === "running" && a.sport !== "running")
            ? ""
            : valid(a[m.key])
              ? converted(m.key, a[m.key] as number)
              : "",
        ),
      ]),
      ...data.health.map((h) => [
        "Health",
        h.date,
        "",
        ...chosen.map((m) =>
          m.kind !== "health"
            ? ""
            : valid(h[m.key])
              ? converted(m.key, h[m.key] as number)
              : "",
        ),
      ]),
    ];
    const url = URL.createObjectURL(
      new Blob([lines.map((row) => row.map(csvCell).join(",")).join("\r\n")], {
        type: "text/csv",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `nowhere-analysis-${data.source}-${data.start}-${data.end}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="analysis-workspace">
      <section className="card analysis-controls">
        <div className="card-heading">
          <div>
            <div className="eyebrow">PERSONAL ANALYSIS</div>
            <h2>Build your view</h2>
          </div>
          <button className="button secondary" onClick={download}>
            Export selected analysis
          </button>
        </div>
        <p className="analysis-note">
          {dateLabel(data.start)} – {dateLabel(data.end)} ·{" "}
          {data.source === "demo"
            ? "Demonstration data"
            : "Your imported Garmin history"}
          . Date controls above apply to every analysis. Biweekly means a
          rolling 14-day period.
        </p>
        <fieldset>
          <legend>Activities to include</legend>
          <div className="analysis-options">
            {["running", "football", "other"].map((s) => (
              <label key={s}>
                <input
                  type="checkbox"
                  checked={sports.includes(s)}
                  onChange={() =>
                    toggle(s, sports, setSports, "nowhere-analysis-sports")
                  }
                />
                {s[0].toUpperCase() + s.slice(1)}
              </label>
            ))}
            <label>
              Minimum duration{" "}
              <select
                aria-label="Minimum analysis duration"
                value={minimum}
                onChange={(e) => setMinimum(Number(e.target.value))}
              >
                <option value={0}>All durations</option>
                <option value={10}>10 minutes</option>
                <option value={20}>20 minutes</option>
                <option value={30}>30 minutes</option>
              </select>
            </label>
          </div>
        </fieldset>
        <fieldset>
          <legend>Data to include in extra analysis</legend>
          <div className="metric-selectors">
            {metrics.map((m) => (
              <label key={m.key}>
                <input
                  type="checkbox"
                  checked={selected.includes(m.key)}
                  onChange={() =>
                    toggle(
                      m.key,
                      selected,
                      setSelected,
                      "nowhere-analysis-metrics",
                    )
                  }
                />
                {m.label}
              </label>
            ))}
          </div>
        </fieldset>
        <details>
          <summary>
            Exclude individual sessions (
            {
              excluded.filter((id) => data.activities.some((a) => a.id === id))
                .length
            }
            )
          </summary>
          <div className="session-selectors">
            {data.activities.map((a) => (
              <label key={a.id}>
                <input
                  type="checkbox"
                  checked={!excluded.includes(a.id)}
                  onChange={() =>
                    toggle(
                      a.id,
                      excluded,
                      setExcluded,
                      `nowhere-analysis-excluded-${data.source}`,
                    )
                  }
                />
                <span>
                  {dateLabel(a.start_time)} · {a.name}
                </span>
              </label>
            ))}
          </div>
        </details>
      </section>
      <div className="stats-grid">
        <section className="stat-card">
          <span>Included sessions</span>
          <strong>{activities.length}</strong>
          <small>
            {sports.length
              ? sports.join(" + ")
              : "Choose a sport to include sessions"}
          </small>
        </section>
        <section className="stat-card">
          <span>Active days</span>
          <strong>
            {daily.size}
            <small> / {days}</small>
          </strong>
          <small>
            {fmt((daily.size / days) * 100)}% of the selected period
          </small>
        </section>
        <section className="stat-card">
          <span>Total training time</span>
          <strong>
            {activities.some((a) => valid(a.duration_seconds))
              ? duration(totalDuration)
              : "—"}
          </strong>
          <small>Measured activity durations</small>
        </section>
        <section className="stat-card">
          <span>Longest recorded session</span>
          <strong>
            {longest ? distance(longest.distance_meters, imperial) : "—"}
          </strong>
          <small>{longest?.name || "No distance recorded"}</small>
        </section>
      </div>
      {selected.includes("distance_meters") && (
        <section className="card">
          <div className="card-heading">
            <div>
              <div className="eyebrow">PROGRESS OVER TIME</div>
              <h2>
                Cumulative distance <MetricInfo metric="Cumulative distance" />
              </h2>
            </div>
            <span>
              {distance(totalDistance, imperial)} {unit}
            </span>
          </div>
          <p className="analysis-note">
            Only recorded distances from included sessions. Points mark active
            days; gaps do not imply unrecorded training.
          </p>
          {timeline.length ? (
            <>
              <div
                className="analysis-chart"
                role="img"
                aria-label={`Cumulative distance across ${daily.size} active days`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={timeline}>
                    <CartesianGrid stroke="var(--line)" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={axis}
                      tickFormatter={(v) => dateLabel(v)}
                    />
                    <YAxis tick={axis} />
                    <Tooltip
                      contentStyle={tooltip}
                      formatter={(v) => [
                        `${fmt(Number(v), 1)} ${unit}`,
                        "Cumulative distance",
                      ]}
                    />
                    <Area
                      dataKey="cumulative"
                      stroke="var(--chart-running)"
                      fill="var(--chart-running)"
                      fillOpacity={0.12}
                      isAnimationActive={!reducedMotion}
                      animationDuration={480}
                      animationEasing="ease-out"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <ChartTable
                headings={[
                  "Date",
                  `Distance (${unit})`,
                  `Cumulative (${unit})`,
                ]}
                rows={timeline.map((r) => [
                  r.date,
                  Number(r.distance.toFixed(2)),
                  Number(r.cumulative.toFixed(2)),
                ])}
              />
            </>
          ) : (
            <p className="analysis-note">
              No included activity distance in this period.
            </p>
          )}
        </section>
      )}
      <section className="card">
        <div className="card-heading">
          <div>
            <div className="eyebrow">CONSISTENCY</div>
            <h2>
              Your training calendar{" "}
              <MetricInfo metric="Your training calendar" />
            </h2>
          </div>
          <span>{daily.size} active days in this period</span>
        </div>
        <p className="analysis-note">
          Each tile is a calendar day. Labels and tile intensity show included
          session counts.
          {days > 366
            ? " The calendar shows the latest 366 days; all selected history remains included in the other analyses."
            : ""}
        </p>
        <div className="training-calendar">
          {Array.from({ length: Math.min(days, 366) }, (_, i) => {
            const date = new Date(`${data.end}T12:00:00Z`);
            date.setUTCDate(date.getUTCDate() - Math.min(days, 366) + 1 + i);
            const key = date.toISOString().slice(0, 10),
              row = daily.get(key);
            return (
              <div
                className={`calendar-day ${row ? "trained" : ""}`}
                key={key}
                title={`${key}: ${row?.sessions || 0} sessions${row ? `, ${fmt(row.distance, 1)} ${unit}` : ""}`}
                aria-label={`${key}: ${row?.sessions || 0} included sessions`}
              >
                <span>{date.getUTCDate()}</span>
                {row && <strong>{row.sessions}</strong>}
              </div>
            );
          })}
        </div>
      </section>
      <div className="analysis-grid">
        {metrics
          .filter((m) => selected.includes(m.key))
          .map((m) => {
            const pool =
              m.kind === "health"
                ? data.health
                : activities.filter(
                    (a) => m.kind !== "running" || a.sport === "running",
                  );
            const values = pool
              .map((v) => ({
                date: ("start_time" in v
                  ? (v as Activity).start_time
                  : String(v.date)
                ).slice(0, 10),
                value: valid(v[m.key])
                  ? converted(m.key, v[m.key] as number)
                  : null,
              }))
              .sort((a, b) => a.date.localeCompare(b.date));
            const observed = values.filter((v) => v.value !== null);
            const average = observed.length
              ? observed.reduce((s, v) => s + v.value!, 0) / observed.length
              : null;
            const u = metricUnit(m.key, m.unit);
            return (
              <section className="card" key={m.key}>
                <div className="card-heading">
                  <div>
                    <div className="eyebrow">
                      {m.kind === "health" ? "DAILY HEALTH" : "PER SESSION"}
                    </div>
                    <h2>
                      {m.label} <MetricInfo metric={m.key} />
                    </h2>
                  </div>
                  <span className="analysis-average">
                    {average === null ? "—" : fmt(average, 1)}{" "}
                    <small>{u} mean</small>
                  </span>
                </div>
                <p className="analysis-note">
                  {observed.length} of {pool.length}{" "}
                  {m.kind === "health" ? "imported days" : "included sessions"}{" "}
                  have this metric. Missing values stay blank.{" "}
                  {m.kind === "running" ? "Running sessions only. " : ""}Mean is
                  per record, not weighted.
                </p>
                {observed.length ? (
                  <>
                    <div
                      className="analysis-chart"
                      role="img"
                      aria-label={`${m.label} trend, ${observed.length} measured values`}
                    >
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={values}>
                          <CartesianGrid
                            vertical={false}
                            stroke="var(--line)"
                          />
                          <XAxis
                            dataKey="date"
                            tick={axis}
                            tickFormatter={(v) => dateLabel(v)}
                          />
                          <YAxis tick={axis} domain={["auto", "auto"]} />
                          <Tooltip
                            contentStyle={tooltip}
                            formatter={(v) => [
                              `${fmt(Number(v), 1)} ${u}`,
                              m.label,
                            ]}
                          />
                          <Line
                            dataKey="value"
                            stroke={
                              m.kind === "health"
                                ? "var(--chart-health)"
                                : "var(--chart-running)"
                            }
                            strokeWidth={2}
                            dot={values.length < 60}
                            connectNulls={false}
                            isAnimationActive={!reducedMotion}
                            animationDuration={480}
                            animationEasing="ease-out"
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                    <ChartTable
                      headings={["Date", `${m.label} (${u})`]}
                      rows={values.map((v) => [
                        v.date,
                        v.value === null
                          ? "Not recorded"
                          : Number(v.value.toFixed(2)),
                      ])}
                    />
                  </>
                ) : (
                  <p className="analysis-empty">
                    No recorded values in this period. Try another period or
                    import more history. This does not establish that your watch
                    is unsupported.
                  </p>
                )}
              </section>
            );
          })}
      </div>
      {selected.includes("pace_seconds_km") &&
        selected.includes("avg_hr_bpm") && (
          <section className="card">
            <div className="card-heading">
              <div>
                <div className="eyebrow">RUNNING RELATIONSHIPS</div>
                <h2>
                  Pace and heart rate{" "}
                  <MetricInfo metric="Pace and heart rate" />
                </h2>
              </div>
              <span>{pairs.length} paired sessions</span>
            </div>
            <p className="analysis-note">
              Average running pace against average heart rate.{" "}
              {r === null
                ? "At least five paired sessions with varying values are needed for correlation."
                : `Pearson correlation: ${r.toFixed(2)}.`}{" "}
              Terrain, heat, duration and workout type influence this
              relationship; it does not establish fitness or causation.
            </p>
            {pairs.length > 0 && (
              <>
                <div
                  className="analysis-chart"
                  role="img"
                  aria-label="Scatter plot of running pace and average heart rate"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart>
                      <CartesianGrid stroke="var(--line)" />
                      <XAxis
                        dataKey="x"
                        type="number"
                        name="Pace"
                        unit={` min/${unit}`}
                        tick={axis}
                        domain={["auto", "auto"]}
                      />
                      <YAxis
                        dataKey="y"
                        type="number"
                        name="Heart rate"
                        unit=" bpm"
                        tick={axis}
                        domain={["auto", "auto"]}
                      />
                      <Tooltip contentStyle={tooltip} />
                      <Scatter
                        data={pairs}
                        fill="var(--chart-running)"
                        isAnimationActive={!reducedMotion}
                        animationDuration={480}
                        animationEasing="ease-out"
                      />
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
                <ChartTable
                  headings={[
                    "Session",
                    `Pace (min/${unit})`,
                    "Heart rate (bpm)",
                  ]}
                  rows={pairs.map((p) => [p.name, Number(p.x.toFixed(2)), p.y])}
                />
              </>
            )}
          </section>
        )}
      <section className="card">
        <div className="card-heading">
          <div>
            <div className="eyebrow">TRAINING HABITS</div>
            <h2>
              When you train <MetricInfo metric="When you train" />
            </h2>
          </div>
        </div>
        <p className="analysis-note">
          Session counts by weekday, across the entire selected period. Uses
          Garmin's recorded activity date.
        </p>
        <div
          className="analysis-chart"
          role="img"
          aria-label="Included sessions by weekday"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weekdays}>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis dataKey="day" tick={axis} />
              <YAxis allowDecimals={false} tick={axis} />
              <Tooltip contentStyle={tooltip} />
              <Bar
                dataKey="sessions"
                name="Sessions"
                fill="var(--chart-football)"
                radius={[6, 6, 0, 0]}
                isAnimationActive={!reducedMotion}
                animationDuration={480}
                animationEasing="ease-out"
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <ChartTable
          headings={["Weekday", "Sessions", "Recorded minutes"]}
          rows={weekdays.map((w) => [
            w.day,
            w.sessions,
            Number(w.minutes.toFixed(1)),
          ])}
        />
      </section>
      {!selected.length && (
        <section className="card">
          <h2>Choose data to explore</h2>
          <p className="analysis-note">
            Select metrics above to add their trends and related analyses.
          </p>
        </section>
      )}
    </div>
  );
}
