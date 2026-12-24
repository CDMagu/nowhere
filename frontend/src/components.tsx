import { StrengthWorkout } from "./StrengthWorkout";
import type { Filters } from "./strengthData";
import { MetricInfo } from "./MetricInfo";
import {
  useMeasurements,
  convertedMeasurement,
  measurementUnit,
} from "./measurements";
import { useReducedMotion } from "./motion";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  ArrowRight,
  Activity as ActivityIcon,
  X,
  Download,
  RefreshCw,
  Search,
  Star,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  AreaChart,
  Area,
} from "recharts";
import type { Activity, Dashboard, Detail, Source } from "./types";
import {
  api,
  average,
  dateLabel,
  distance,
  downloadCsv,
  duration,
  clockDuration,
  fmt,
  label,
  pace,
  present,
} from "./utils";

export function Stat({
  name,
  value,
  unit,
  delta,
  foot,
  goodDown = false,
}: {
  name: string;
  value: string;
  unit?: string;
  delta?: number | null;
  foot?: string;
  goodDown?: boolean;
}) {
  const good = delta != null && (goodDown ? delta < 0 : delta > 0);
  return (
    <article className="stat">
      <div className="stat-label">
        <span>{name}</span> <MetricInfo metric={name} />
      </div>
      <div className="stat-value">
        {value}
        <span>{unit}</span>
      </div>
      <div className="stat-foot">
        {delta != null ? (
          <>
            <span className={`delta ${good ? "positive" : ""}`}>
              {delta >= 0 ? (
                <ArrowUpRight size={14} />
              ) : (
                <ArrowDownRight size={14} />
              )}{" "}
              {Math.abs(delta).toFixed(1)}%
            </span>
            <span>vs previous period</span>
          </>
        ) : (
          <span>{foot || "No previous-period comparison"}</span>
        )}
      </div>
    </article>
  );
}

export function TrainingChart({
  data,
  imperial,
  football = false,
}: {
  data: Dashboard;
  imperial: boolean;
  football?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const series = data.series.map((s) => ({
    ...s,
    running: s.running / (imperial ? 1.609344 : 1),
    football: s.football / (imperial ? 1.609344 : 1),
  }));
  return (
    <section className="card chart-card">
      <div className="card-heading">
        <div>
          <div className="eyebrow">THE BIG PICTURE</div>
          <h2>{football ? "Time on the pitch" : "Consistency adds up"}</h2>
          <p>Weekly distance · boundary weeks show only selected dates</p>
        </div>
        <span className="chart-unit">{imperial ? "MILES" : "KILOMETRES"}</span>
      </div>
      <div className="chart-wrap">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={series}
            margin={{ top: 14, right: 4, bottom: 0, left: -18 }}
            barGap={5}
          >
            <CartesianGrid
              vertical={false}
              stroke="var(--line)"
              strokeDasharray="3 4"
            />
            <XAxis
              dataKey="date"
              tickFormatter={(v) => dateLabel(v)}
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 12, fill: "var(--muted)" }}
              minTickGap={25}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 12, fill: "var(--muted)" }}
            />
            <Tooltip
              labelFormatter={(v) => `Week of ${dateLabel(String(v))}`}
              formatter={(v, name) => [
                `${Number(v).toFixed(1)} ${imperial ? "mi" : "km"}`,
                name,
              ]}
              contentStyle={{
                borderRadius: 12,
                border: "1px solid var(--line)",
                fontSize: 12,
              }}
              cursor={{ fill: "var(--surface-raised)" }}
            />
            {!football && (
              <Bar
                dataKey="running"
                name="Running"
                fill="var(--chart-running)"
                radius={[5, 5, 0, 0]}
                maxBarSize={30}
                isAnimationActive={!reducedMotion}
                animationDuration={480}
                animationEasing="ease-out"
              />
            )}
            <Bar
              dataKey="football"
              name="Football"
              fill="var(--chart-football)"
              radius={[5, 5, 0, 0]}
              maxBarSize={30}
              isAnimationActive={!reducedMotion}
              animationDuration={480}
              animationEasing="ease-out"
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="chart-legend">
        {!football && (
          <span>
            <i className="dot green" />
            Running
          </span>
        )}
        <span>
          <i className="dot lime" />
          Football
        </span>
        <span className="legend-note">Every session counts.</span>
      </div>
    </section>
  );
}

export function HealthChart({
  data,
  metric,
  title,
  color = "var(--chart-running)",
  unit = "",
}: {
  data: Dashboard;
  metric: string;
  title: string;
  color?: string;
  unit?: string;
}) {
  const measurementPrefs = useMeasurements();
  const reducedMotion = useReducedMotion();
  unit = measurementUnit(metric, unit, measurementPrefs);
  const values = data.health.map((h) => ({
    date: h.date,
    value: present(h[metric])
      ? metric === "sleep_seconds"
        ? Number(h[metric]) / 3600
        : convertedMeasurement(metric, Number(h[metric]), measurementPrefs)
      : null,
  }));
  return (
    <section className="card health-chart">
      <div className="card-heading">
        <div>
          <div className="eyebrow">RECOVERY TREND</div>
          <h2>
            {title} <MetricInfo metric={metric} />
          </h2>
        </div>
        <span className="chart-unit">{unit}</span>
      </div>
      {values.some((v) => v.value !== null) ? (
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={values}
              margin={{ top: 10, right: 5, left: -18, bottom: 0 }}
            >
              <CartesianGrid
                vertical={false}
                stroke="var(--line)"
                strokeDasharray="3 4"
              />
              <XAxis
                dataKey="date"
                tickFormatter={(v) => dateLabel(v)}
                axisLine={false}
                tickLine={false}
                minTickGap={40}
                tick={{ fontSize: 12 }}
              />
              <YAxis
                domain={["auto", "auto"]}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12 }}
              />
              <Tooltip
                labelFormatter={(v) => dateLabel(String(v))}
                formatter={(v) => [`${Number(v).toFixed(1)} ${unit}`, title]}
                contentStyle={{ borderRadius: 12, fontSize: 12 }}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke={color}
                fill={color}
                fillOpacity={0.08}
                strokeWidth={2}
                connectNulls={false}
                isAnimationActive={!reducedMotion}
                animationDuration={480}
                animationEasing="ease-out"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <Empty
          title="No recorded measurements"
          text="Sync health data for this period. Availability depends on your device and recording settings."
        />
      )}
    </section>
  );
}

export function Empty({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <ActivityIcon size={25} />
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}

const activitySortColumns = [
  {
    key: "start_time",
    label: "Activity date",
    compactLabel: "Activity",
    initial: "descending",
  },
  { key: "distance_meters", label: "Distance", initial: "descending" },
  {
    key: "duration_seconds",
    label: "Duration",
    compactLabel: "Time",
    initial: "descending",
  },
  { key: "pace_seconds_km", label: "Pace", initial: "ascending" },
  { key: "avg_hr_bpm", label: "Avg. HR", initial: "descending" },
] as const;

type ActivitySortKey = (typeof activitySortColumns)[number]["key"];

function activityLocalTimestamp(value: string) {
  return value.replace(
    /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):/,
    (_, date: string, hour: string) => `${date}T${hour.padStart(2, "0")}:`,
  );
}

function activitySortValue(activity: Activity, key: ActivitySortKey) {
  if (key === "start_time")
    return activityLocalTimestamp(activity.start_time) || null;
  const value = activity[key];
  if (
    key === "pace_seconds_km" &&
    (activity.sport === "football" || value === 0)
  )
    return null;
  return present(value) ? value : null;
}

export const emptyActivityRanges = {
  minDistance: "",
  maxDistance: "",
  minDuration: "",
  maxDuration: "",
};
type ActivityRanges = typeof emptyActivityRanges;

function activityBound(input: string) {
  const text = input.trim().replace(",", ".");
  if (!text) return null;
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) ? Number(text) : NaN;
}

function matchesActivityRange(
  value: unknown,
  scale: number,
  min: number | null,
  max: number | null,
) {
  if (min === null && max === null) return true;
  if (!present(value)) return false;
  const measured = value / scale;
  // Unit conversion can differ from an exact endpoint by a few floating-point steps.
  const atLimit = (limit: number) =>
    Math.abs(measured - limit) <=
    Math.max(measured, limit) * Number.EPSILON * 4;
  return (
    (min === null || measured >= min || atLimit(min)) &&
    (max === null || measured <= max || atLimit(max))
  );
}

export function ActivityTable({
  activities,
  source,
  imperial,
  onSelect,
  compact = false,
  onCompare,
  ranges = emptyActivityRanges,
  onRangesChange,
  onFavouriteChange,
  favouritesOnly = false,
  onFavouritesOnlyChange,
}: {
  activities: Activity[];
  source: Source;
  imperial: boolean;
  onSelect: (id: string) => void;
  compact?: boolean;
  onCompare?: (items: Activity[]) => void;
  ranges?: ActivityRanges;
  onRangesChange?: (ranges: ActivityRanges) => void;
  onFavouriteChange?: (id: string, favourite: boolean) => Promise<void>;
  favouritesOnly?: boolean;
  onFavouritesOnlyChange?: (only: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [sport, setSport] = useState("all");
  const [savingFavourite, setSavingFavourite] = useState(false);
  const [favouriteError, setFavouriteError] = useState("");
  const favouritesFilterRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [sort, setSort] = useState<{
    key: ActivitySortKey;
    direction: "ascending" | "descending";
  }>({ key: "start_time", direction: "descending" });
  useEffect(() => setSelected([]), [source]);
  const minDistance = activityBound(ranges.minDistance);
  const maxDistance = activityBound(ranges.maxDistance);
  const minDuration = activityBound(ranges.minDuration);
  const maxDuration = activityBound(ranges.maxDuration);
  const distanceScale = imperial ? 1609.344 : 1000;
  const rangeFields = [
    ["minDistance", `Min distance (${imperial ? "mi" : "km"})`],
    ["maxDistance", `Max distance (${imperial ? "mi" : "km"})`],
    ["minDuration", "Min duration (min)"],
    ["maxDuration", "Max duration (min)"],
  ] as const;
  const hasRanges = rangeFields.some(([key]) => ranges[key].trim() !== "");
  const rangeError = [minDistance, maxDistance, minDuration, maxDuration].some(
    (bound) => bound !== null && !Number.isFinite(bound),
  )
    ? "Enter a non-negative number for each range limit."
    : (minDistance !== null &&
          maxDistance !== null &&
          minDistance > maxDistance) ||
        (minDuration !== null &&
          maxDuration !== null &&
          minDuration > maxDuration)
      ? "A minimum cannot be greater than its maximum."
      : "";
  const filtered = activities.filter(
    (a) =>
      (sport === "all" || a.sport === sport) &&
      (!favouritesOnly || a.favourite) &&
      `${a.name} ${a.type}`.toLowerCase().includes(query.toLowerCase()) &&
      !rangeError &&
      matchesActivityRange(
        a.distance_meters,
        distanceScale,
        minDistance,
        maxDistance,
      ) &&
      matchesActivityRange(a.duration_seconds, 60, minDuration, maxDuration),
  );
  if (!compact) {
    filtered.sort((a, b) => {
      const left = activitySortValue(a, sort.key);
      const right = activitySortValue(b, sort.key);
      if (left === null) return right === null ? 0 : 1;
      if (right === null) return -1;
      const order = left < right ? -1 : left > right ? 1 : 0;
      return sort.direction === "ascending" ? order : -order;
    });
  }
  function exportFiltered() {
    const unit = imperial ? "mi" : "km";
    const kilometresPerUnit = imperial ? 1.609344 : 1;
    downloadCsv(`nowhere-activities-${source}-filtered.csv`, [
      [
        "Activity",
        "Start time (local)",
        "Type",
        "Sport",
        `Distance (${unit})`,
        "Duration (s)",
        `Pace (s/${unit})`,
        "Avg. HR (bpm)",
      ],
      ...filtered.map((activity) => {
        const paceValue = activitySortValue(activity, "pace_seconds_km");
        return [
          activity.name,
          activityLocalTimestamp(activity.start_time),
          activity.type,
          activity.sport,
          present(activity.distance_meters)
            ? activity.distance_meters / (1000 * kilometresPerUnit)
            : null,
          present(activity.duration_seconds) ? activity.duration_seconds : null,
          present(paceValue) ? paceValue * kilometresPerUnit : null,
          present(activity.avg_hr_bpm) ? activity.avg_hr_bpm : null,
        ];
      }),
    ]);
  }
  return (
    <section className="card activity-card">
      <div className="card-heading">
        <div>
          <div className="eyebrow">YOUR TRAINING LOG</div>
          <h2>
            {compact ? "Recent activities" : "Every effort, in one place"}
          </h2>
          <p role={compact ? undefined : "status"}>
            {compact
              ? "A little more progress, every time."
              : `${filtered.length} ${filtered.length === 1 ? "activity" : "activities"} in the selected period`}
          </p>
        </div>
        {!compact && (
          <a
            className="icon-button"
            href={`/api/export?source=${source}&format=csv`}
            aria-label="Export all activities as CSV"
          >
            <Download size={18} />
          </a>
        )}
      </div>
      {!compact && (
        <div className="table-tools">
          <label className="search">
            <Search size={16} />
            <input
              aria-label="Search activities"
              placeholder="Search your activities…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <select
            aria-label="Filter sport"
            value={sport}
            onChange={(e) => setSport(e.target.value)}
          >
            <option value="all">All sports</option>
            <option value="running">Running</option>
            <option value="football">Football</option>
            <option value="strength">Strength</option>
            <option value="other">Other</option>
          </select>
          {onFavouritesOnlyChange && (
            <label className="favourites-filter">
              <input
                ref={favouritesFilterRef}
                type="checkbox"
                checked={favouritesOnly}
                onChange={(event) =>
                  onFavouritesOnlyChange(event.target.checked)
                }
              />
              Favourites only
            </label>
          )}
          <button
            className="button secondary filtered-export-button"
            type="button"
            disabled={!filtered.length}
            onClick={exportFiltered}
          >
            <Download size={16} aria-hidden="true" />
            Export filtered CSV
          </button>
          {onCompare && (
            <button
              className="button secondary"
              disabled={selected.length < 2}
              onClick={() =>
                onCompare(activities.filter((a) => selected.includes(a.id)))
              }
            >
              Compare ({selected.length}/3)
            </button>
          )}
        </div>
      )}
      {favouriteError && (
        <p className="hint" role="alert">
          {favouriteError}
        </p>
      )}
      {onRangesChange && (
        <details className="activity-ranges">
          <summary>
            Distance and duration filters{hasRanges ? " (active)" : ""}
          </summary>
          <div className="activity-range-fields">
            {rangeFields.map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  type="text"
                  inputMode="decimal"
                  value={ranges[key]}
                  onChange={(event) => {
                    const value = event.target.value;
                    onRangesChange({ ...ranges, [key]: value });
                  }}
                />
              </label>
            ))}
            <button
              type="button"
              className="button secondary"
              disabled={!hasRanges}
              onClick={() => onRangesChange(emptyActivityRanges)}
            >
              Reset ranges
            </button>
          </div>
        </details>
      )}
      {rangeError && (
        <p className="hint" role="alert">
          {rangeError}
        </p>
      )}
      {filtered.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {!compact && onCompare && (
                  <th>
                    <span className="sr-only">Compare</span>
                  </th>
                )}
                {activitySortColumns.map((column) => {
                  const { key, label, initial } = column;
                  if (compact)
                    return (
                      <th key={key}>
                        {"compactLabel" in column ? column.compactLabel : label}
                      </th>
                    );
                  const direction =
                    sort.key === key ? sort.direction : undefined;
                  const Arrow =
                    direction === "ascending"
                      ? ArrowUp
                      : direction === "descending"
                        ? ArrowDown
                        : ArrowUpDown;
                  return (
                    <th
                      key={key}
                      scope="col"
                      aria-sort={direction}
                      className="activity-sort-heading"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setSort({
                            key,
                            direction:
                              direction === "ascending"
                                ? "descending"
                                : direction === "descending"
                                  ? "ascending"
                                  : initial,
                          })
                        }
                      >
                        {label} <Arrow size={14} aria-hidden="true" />
                      </button>
                    </th>
                  );
                })}
                {onFavouriteChange && (
                  <th scope="col">
                    <span className="sr-only">Favourite</span>
                  </th>
                )}
                <th>
                  <span className="sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {(compact ? filtered.slice(0, 5) : filtered).map((a) => (
                <tr key={a.id}>
                  {!compact && onCompare && (
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Compare ${a.name} on ${dateLabel(a.start_time)}`}
                        checked={selected.includes(a.id)}
                        disabled={
                          !selected.includes(a.id) && selected.length >= 3
                        }
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [...selected, a.id]
                              : selected.filter((id) => id !== a.id),
                          )
                        }
                      />
                    </td>
                  )}
                  <td>
                    <button
                      className="activity-name"
                      onClick={() => onSelect(a.id)}
                    >
                      <span className={`sport-icon ${a.sport}`}>
                        {a.sport === "football" ? (
                          "⚽"
                        ) : (
                          <ActivityIcon size={17} />
                        )}
                      </span>
                      <span>
                        <strong>{a.name}</strong>
                        <small>
                          {dateLabel(a.start_time)}{" "}
                          <span>· {label(a.type)}</span>
                        </small>
                      </span>
                    </button>
                  </td>
                  <td>
                    {distance(a.distance_meters, imperial)}{" "}
                    <small>{imperial ? "mi" : "km"}</small>
                  </td>
                  <td>{duration(a.duration_seconds)}</td>
                  <td>
                    {a.sport === "football"
                      ? "—"
                      : pace(a.pace_seconds_km, imperial)}
                    {a.sport !== "football" && (
                      <small> /{imperial ? "mi" : "km"}</small>
                    )}
                  </td>
                  <td>
                    {fmt(a.avg_hr_bpm)} <small>bpm</small>
                  </td>
                  {onFavouriteChange && (
                    <td>
                      <button
                        type="button"
                        className="icon-button favourite-toggle"
                        aria-label={`Favourite ${a.name} on ${dateLabel(a.start_time)}`}
                        aria-pressed={Boolean(a.favourite)}
                        aria-disabled={savingFavourite}
                        onClick={async (event) => {
                          if (savingFavourite) return;
                          const button = event.currentTarget;
                          setSavingFavourite(true);
                          setFavouriteError("");
                          try {
                            await onFavouriteChange(a.id, !a.favourite);
                            if (
                              favouritesFilterRef.current?.checked &&
                              a.favourite &&
                              (document.activeElement === button ||
                                (!button.isConnected &&
                                  document.activeElement === document.body))
                            ) {
                              favouritesFilterRef.current?.focus();
                            }
                          } catch (error) {
                            setFavouriteError((error as Error).message);
                          } finally {
                            setSavingFavourite(false);
                          }
                        }}
                      >
                        <Star
                          size={17}
                          aria-hidden="true"
                          fill={a.favourite ? "currentColor" : "none"}
                        />
                      </button>
                    </td>
                  )}
                  <td>
                    <button
                      className="icon-button"
                      onClick={() => onSelect(a.id)}
                      aria-label={`View ${a.name}`}
                    >
                      <ArrowRight size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : rangeError ? null : (
        <Empty
          title={
            hasRanges || favouritesOnly || query || sport !== "all"
              ? "No matching activities"
              : "No activities here yet"
          }
          text={
            hasRanges || favouritesOnly || query || sport !== "all"
              ? "Try changing your filters."
              : "Choose a different date range or sync your Garmin account."
          }
        />
      )}
    </section>
  );
}

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    const current = ref.current;
    return () => current?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      aria-label={title}
    >
      <div className="modal-header">
        <h2>{title}</h2>
        <button
          className="icon-button"
          onClick={onClose}
          aria-label="Close dialog"
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

const detailMetrics: Record<string, string> = {
  max_hr_bpm: "Max heart rate · bpm",
  calories: "Energy · kcal",
  elevation_gain_meters: "Elevation gain · m",
  elevation_loss_meters: "Elevation loss · m",
  avg_cadence: "Cadence · recorded steps/min",
  avg_power_watts: "Average power · W",
  max_power_watts: "Max power · W",
  avg_stride_length_cm: "Stride length · cm",
  avg_ground_contact_time_ms: "Ground contact · ms",
  avg_vertical_oscillation_cm: "Vertical oscillation · cm",
  training_effect: "Aerobic effect · /5",
  anaerobic_training_effect: "Anaerobic effect · /5",
  training_load: "Training load",
  max_speed_mps: "Max speed · m/s",
  recovery_hr_bpm: "Recovery HR · bpm",
  body_battery_impact: "Body Battery change",
  moving_duration_seconds: "Moving time · seconds",
  elapsed_duration_seconds: "Elapsed time · seconds",
};
export function ActivityDetail({
  id,
  source,
  imperial,
  onClose,
  onChanged,
  strengthFilters,
  setStrengthFilters,
  focusedStrengthSet,
  onStrengthExercise,
  onStrengthChanged,
}: {
  id: string;
  source: Source;
  imperial: boolean;
  onClose: () => void;
  onChanged: () => void;
  strengthFilters: Filters;
  setStrengthFilters: (filters: Filters) => void;
  focusedStrengthSet?: string;
  onStrengthExercise: (key: string) => void;
  onStrengthChanged: () => void;
}) {
  const measurementPrefs = useMeasurements();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    api<Detail>(`/activities/${encodeURIComponent(id)}?source=${source}`, {
      signal: ctrl.signal,
    })
      .then(setData)
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => ctrl.abort();
  }, [id, source]);
  async function load() {
    setBusy(true);
    setError("");
    try {
      setData(
        await api<Detail>(
          `/activities/${encodeURIComponent(id)}?source=${source}&refresh=true`,
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={data?.activity.name || "Activity details"} onClose={onClose}>
      {error && (
        <div className="alert" role="alert">
          {error}
        </div>
      )}
      {!data ? (
        <div className="empty">Loading activity…</div>
      ) : (
        <>
          <p className="muted">
            {dateLabel(data.activity.start_time, true)} ·{" "}
            {label(data.activity.type)}
          </p>
          <div className="detail-stats">
            {data.activity.sport !== "strength" && (
              <Stat
                name="Distance"
                value={distance(data.activity.distance_meters, imperial)}
                unit={imperial ? "mi" : "km"}
                foot="Recorded by Garmin"
              />
            )}
            <Stat
              name="Duration"
              value={duration(data.activity.duration_seconds)}
              foot="Activity time"
            />
            {data.activity.sport !== "strength" && (
              <Stat
                name="Average pace"
                value={pace(data.activity.pace_seconds_km, imperial)}
                unit={`/${imperial ? "mi" : "km"}`}
                foot="Total time ÷ distance"
              />
            )}
          </div>
          {data.activity.sport === "strength" && (
            <StrengthWorkout
              id={id}
              source={source}
              filters={strengthFilters}
              setFilters={setStrengthFilters}
              onChanged={onStrengthChanged}
              focusedSet={focusedStrengthSet}
              onExercise={onStrengthExercise}
            />
          )}
          <dl className="metric-grid">
            <div>
              <dt>Average heart rate · bpm</dt>
              <dd>{fmt(data.activity.avg_hr_bpm)}</dd>
            </div>
            {Object.entries(detailMetrics).map(([key, title]) => (
              <div key={key}>
                <dt>
                  {measurementUnit(
                    key,
                    title.split(" · ")[1] ?? "",
                    measurementPrefs,
                  )
                    ? `${title.split(" · ")[0]} · ${measurementUnit(key, title.split(" · ")[1] ?? "", measurementPrefs)}`
                    : title}
                </dt>
                <dd>
                  {fmt(
                    present(data.activity[key])
                      ? convertedMeasurement(
                          key,
                          Number(data.activity[key]),
                          measurementPrefs,
                        )
                      : null,
                    key.includes("effect") || key.includes("speed") ? 1 : 0,
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <p className="hint">
            A dash means the metric was not returned for this activity. Cadence
            is shown as returned by Garmin MCP.
          </p>
          {source === "live" && (
            <label className="local-classification">
              Classify in nowhere
              <select
                value={String(data.activity.sport)}
                onChange={async (e) => {
                  try {
                    const sport = e.target.value;
                    await api(`/activities/${encodeURIComponent(id)}/sport`, {
                      method: "PUT",
                      body: JSON.stringify({ sport }),
                    });
                    setData({ ...data, activity: { ...data.activity, sport } });
                    onChanged();
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                <option value="running">Running</option>
                <option value="football">Football</option>
                <option value="strength">Strength</option>
                <option value="other">Other</option>
              </select>
              <small>
                Useful for football recorded as cardio. Saves locally.
              </small>
            </label>
          )}
          {data.activity.sport !== "strength" && (
            <>
              <div className="section-heading">
                <h3>Lap splits</h3>
                {source === "live" && (
                  <button
                    className="button secondary"
                    onClick={load}
                    disabled={busy}
                  >
                    <RefreshCw size={15} className={busy ? "spin" : ""} />
                    {busy ? "Loading…" : "Load Garmin splits"}
                  </button>
                )}
              </div>
              {data.laps?.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Lap</th>
                        <th>Distance</th>
                        <th>Time</th>
                        <th>Pace</th>
                        <th>Avg. HR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.laps.map((lap, i) => (
                        <tr key={i}>
                          <td>{String(lap.lap_number ?? i + 1)}</td>
                          <td>
                            {distance(lap.distance_meters, imperial)}{" "}
                            {imperial ? "mi" : "km"}
                          </td>
                          <td>{clockDuration(lap.duration_seconds)}</td>
                          <td>
                            {pace(
                              present(lap.distance_meters) &&
                                lap.distance_meters > 0 &&
                                present(lap.duration_seconds)
                                ? lap.duration_seconds /
                                    (lap.distance_meters / 1000)
                                : null,
                              imperial,
                            )}
                          </td>
                          <td>{fmt(lap.avg_hr_bpm)} bpm</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="hint">
                  {source === "live"
                    ? "Load splits while connected to Garmin. Once retrieved, they are cached for offline viewing."
                    : "No splits were recorded."}
                </p>
              )}
              {data.zones != null && (
                <details className="raw-details">
                  <summary>Recorded heart-rate zones</summary>
                  <JsonMetrics value={data.zones} />
                </details>
              )}
              <details className="raw-details">
                <summary>All returned activity fields</summary>
                <JsonMetrics value={data.activity} />
              </details>
            </>
          )}
        </>
      )}
    </Modal>
  );
}

export function Comparison({
  items,
  imperial,
  onClose,
}: {
  items: Activity[];
  imperial: boolean;
  onClose: () => void;
}) {
  const measurementPrefs = useMeasurements();
  const rows: [string, (a: Activity) => string][] = [
    [
      "Distance",
      (a) =>
        `${distance(a.distance_meters, imperial)} ${imperial ? "mi" : "km"}`,
    ],
    ["Duration", (a) => duration(a.duration_seconds)],
    ["Average pace", (a) => pace(a.pace_seconds_km, imperial)],
    ["Average HR", (a) => `${fmt(a.avg_hr_bpm)} bpm`],
    [
      "Elevation",
      (a) =>
        `${fmt(present(a.elevation_gain_meters) ? convertedMeasurement("elevation_gain_meters", a.elevation_gain_meters, measurementPrefs) : null)} ${measurementPrefs.elevation_unit}`,
    ],
    ["Cadence", (a) => fmt(a.avg_cadence)],
    ["Power", (a) => `${fmt(a.avg_power_watts)} W`],
    ["Aerobic effect", (a) => fmt(a.training_effect, 1)],
    ["Training load", (a) => fmt(a.training_load)],
  ];
  return (
    <Modal title="Session comparison" onClose={onClose}>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Metric</th>
              {items.map((a) => (
                <th key={a.id}>
                  {a.name}
                  <small className="block">{dateLabel(a.start_time)}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, format]) => (
              <tr key={name}>
                <td>{name}</td>
                {items.map((a) => (
                  <td key={a.id}>{format(a)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        Compare similar sessions for useful context. Missing measurements are
        shown as dashes.
      </p>
    </Modal>
  );
}

export function JsonMetrics({
  value,
  depth = 0,
}: {
  value: unknown;
  depth?: number;
}) {
  const measurementPrefs = useMeasurements();
  if (value == null) return <span className="muted">Not recorded</span>;
  if (typeof value !== "object") return <span>{String(value)}</span>;
  if (depth > 5) return <pre>{JSON.stringify(value, null, 2)}</pre>;
  const entries = Array.isArray(value)
    ? value.map((v, i) => [String(i + 1), v] as const)
    : Object.entries(value);
  return (
    <dl className="json-metrics">
      {entries.map(([key, v]) => (
        <div key={key}>
          <dt>
            {measurementUnit(key, "", measurementPrefs)
              ? `${label(key.replace(/_(kg|cm|meters|mps)$/, ""))} · ${measurementUnit(key, "", measurementPrefs)}`
              : label(key)}
          </dt>
          <dd>
            {typeof v === "object" && v !== null ? (
              <details>
                <summary>
                  {Array.isArray(v) ? `${v.length} records` : "View fields"}
                </summary>
                <JsonMetrics value={v} depth={depth + 1} />
              </details>
            ) : v == null ? (
              "—"
            ) : typeof v === "number" &&
              measurementUnit(key, "", measurementPrefs) ? (
              fmt(convertedMeasurement(key, v, measurementPrefs), 1)
            ) : (
              String(v)
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Recovery({ data }: { data: Dashboard }) {
  const h = data.health;
  const last = h.at(-1);
  return (
    <>
      <div className="stats-grid">
        <Stat
          name="Average sleep"
          value={duration(average(h.map((v) => v.sleep_seconds)))}
          foot={`${h.filter((v) => present(v.sleep_seconds)).length} recorded nights`}
        />
        <Stat
          name="Resting heart rate"
          value={fmt(average(h.map((v) => v.resting_heart_rate_bpm)))}
          unit="bpm"
          foot="Period average"
        />
        <Stat
          name="Overnight HRV"
          value={fmt(average(h.map((v) => v.avg_overnight_hrv)))}
          unit="ms"
          foot="Period average"
        />
        <Stat
          name="Sleep score"
          value={fmt(average(h.map((v) => v.sleep_score)))}
          unit="/100"
          foot="Period average"
        />
      </div>
      <div className="two-column">
        <HealthChart
          data={data}
          metric="sleep_seconds"
          title="Rest starts here"
          unit="HOURS"
        />
        <HealthChart
          data={data}
          metric="avg_overnight_hrv"
          title="Your overnight HRV"
          unit="ms"
        />
      </div>
      <div className="two-column">
        <HealthChart
          data={data}
          metric="resting_heart_rate_bpm"
          title="Resting heart rate"
          unit="bpm"
        />
        <HealthChart
          data={data}
          metric="weight_kg"
          title="Weight over time"
          unit="kg"
        />
      </div>
      <section className="card">
        <div className="card-heading">
          <div>
            <div className="eyebrow">LATEST RECORDED DAY</div>
            <h2>{last ? dateLabel(last.date, true) : "Health measurements"}</h2>
          </div>
        </div>
        {last ? (
          <JsonMetrics
            value={Object.fromEntries(
              Object.entries(last).filter(([k]) => !k.startsWith("_")),
            )}
          />
        ) : (
          <Empty
            title="Your recovery story starts here"
            text="Include health data when syncing your Garmin account."
          />
        )}
      </section>
      <section className="card">
        <div className="card-heading">
          <div>
            <div className="eyebrow">FROM GARMIN</div>
            <h2>Training & performance</h2>
            <p>
              Recorded metrics, predictions, thresholds and body measurements.
            </p>
          </div>
        </div>
        {data.extras.length ? (
          data.extras.map((v, i) => (
            <details className="raw-details" key={i}>
              <summary>{label(v.name)}</summary>
              <JsonMetrics value={v.payload} />
            </details>
          ))
        ) : (
          <p className="hint">
            No advanced datasets have been returned yet. Availability depends on
            your device and training history.
          </p>
        )}
      </section>
    </>
  );
}

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
export function Performance({ data }: { data: Dashboard }) {
  function dataset(name: string) {
    const payload = object(data.extras.find((e) => e.name === name)?.payload);
    return object(payload.data ?? payload);
  }
  const training = dataset("get_training_status");
  const predictions = object(dataset("get_race_predictions").predictions);
  const recovery = dataset("get_recovery_time_remaining");
  return (
    <section className="card">
      <div className="card-heading">
        <div>
          <div className="eyebrow">FROM YOUR GARMIN</div>
          <h2>A wider view of your fitness</h2>
          <p>
            Latest synced Garmin assessments · independent of the selected
            activity period
          </p>
        </div>
      </div>
      <div className="performance-summary">
        <div>
          <small>Running VO₂ max</small>
          <strong>
            {fmt(
              training.vo2_max_precise ??
                training.vo2_max ??
                training.vo2_max_running,
              1,
            )}
          </strong>
          <span>ml/kg/min</span>
        </div>
        <div>
          <small>Training status</small>
          <strong className="text-metric">
            {typeof training.training_status === "string"
              ? label(training.training_status.toLowerCase())
              : "—"}
          </strong>
          <span>Garmin assessment</span>
        </div>
        <div>
          <small>Acute load</small>
          <strong>{fmt(training.acute_load)}</strong>
          <span>Recorded training load</span>
        </div>
        <div>
          <small>Recovery time</small>
          <strong>
            {fmt(recovery.recovery_time_hours ?? recovery.remaining_hours, 1)}
          </strong>
          <span>hours · when available</span>
        </div>
      </div>
      <div className="prediction-row">
        {["5K", "10K", "half_marathon", "marathon"].map((key) => {
          const p = object(predictions[key]);
          return (
            <div key={key}>
              <span>{label(key)}</span>
              <strong>{typeof p.time === "string" ? p.time : "—"}</strong>
              <small>Garmin prediction</small>
            </div>
          );
        })}
      </div>
      <p className="hint">
        These are Garmin estimates, not measured race results. Missing
        assessments remain blank.
      </p>
      {data.extras
        .filter(
          (e) =>
            e.name === "get_personal_record" ||
            e.name === "get_lactate_threshold",
        )
        .map((e) => (
          <details key={e.name} className="raw-details">
            <summary>{label(e.name)}</summary>
            <JsonMetrics value={e.payload} />
          </details>
        ))}
    </section>
  );
}

export function RunTrends({
  data,
  imperial,
}: {
  data: Dashboard;
  imperial: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const runs = [...data.activities]
    .filter((a) => a.sport === "running")
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  const sessions = runs.map((a) => ({
    date: a.start_time.slice(0, 10),
    pace: a.pace_seconds_km ?? null,
    hr: a.avg_hr_bpm ?? null,
    name: a.name,
  }));
  return (
    <div className="two-column">
      {(["pace", "hr"] as const).map((metric) => (
        <section key={metric} className="card health-chart">
          <div className="card-heading">
            <div>
              <div className="eyebrow">SESSION BY SESSION</div>
              <h2>
                {metric === "pace"
                  ? "Your running pace"
                  : "Heart rate during runs"}
              </h2>
              <p>Whole-session averages · missing measurements leave gaps</p>
            </div>
            <span className="chart-unit">
              {metric === "pace" ? `/${imperial ? "mi" : "km"}` : "bpm"}
            </span>
          </div>
          {sessions.some((s) => present(s[metric])) ? (
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={sessions}
                  margin={{ top: 10, right: 8, left: -5, bottom: 0 }}
                >
                  <CartesianGrid
                    vertical={false}
                    stroke="var(--line)"
                    strokeDasharray="3 4"
                  />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(v) => dateLabel(v)}
                    axisLine={false}
                    tickLine={false}
                    minTickGap={40}
                    tick={{ fontSize: 10 }}
                  />
                  <YAxis
                    domain={["auto", "auto"]}
                    tickFormatter={(v) =>
                      metric === "pace" ? pace(v, imperial) : String(v)
                    }
                    reversed={metric === "pace"}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10 }}
                  />
                  <Tooltip
                    labelFormatter={(v) => dateLabel(String(v))}
                    formatter={(v) => [
                      metric === "pace"
                        ? pace(Number(v), imperial)
                        : `${v} bpm`,
                      metric === "pace" ? "Pace" : "Average heart rate",
                    ]}
                    contentStyle={{ borderRadius: 12, fontSize: 12 }}
                  />
                  <Area
                    dataKey={metric}
                    stroke="var(--chart-running)"
                    fill="var(--chart-running)"
                    fillOpacity={0.05}
                    strokeWidth={2}
                    isAnimationActive={!reducedMotion}
                    animationDuration={480}
                    animationEasing="ease-out"
                    connectNulls={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <Empty
              title="No measurements yet"
              text="Recorded running sessions will build this chart."
            />
          )}
        </section>
      ))}
    </div>
  );
}
