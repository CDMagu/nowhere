import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Download, Flag, Save, RefreshCw } from "lucide-react";
import { api, csvCell, dateLabel, pace } from "./utils";
import { useReducedMotion } from "./motion";
import { MetricInfo } from "./MetricInfo";
import type { Dashboard, Source } from "./types";

const distances = {
  "5k": { label: "5K", meters: 5000 },
  "10k": { label: "10K", meters: 10000 },
  half: { label: "Half marathon", meters: 21097.5 },
  marathon: { label: "Marathon", meters: 42195 },
};
type RaceDistance = keyof typeof distances;
type RacePlan = {
  name: string;
  race_date: string;
  distance: RaceDistance;
};
export type RacePlanEditor = {
  draft: RacePlan | null;
  saving: boolean;
  error: string;
  message: string;
};
type SetRacePlanEditor = Dispatch<SetStateAction<RacePlanEditor>>;
type Snapshot = {
  date: string | null;
  date_basis: string;
  times: Record<RaceDistance, number | null>;
};
type Result = {
  id: string;
  name: string;
  race_date: string;
  distance: RaceDistance;
  time_seconds: number;
  timing: "chip" | "gun" | "manual";
  location: string;
  notes: string;
  activity_id: string | null;
  prediction?: Snapshot | null;
};
type RaceData = {
  history: Snapshot[];
  latest: Snapshot | null;
  latest_by_distance: Record<RaceDistance, Snapshot | null>;
  results: Result[];
  goals: Partial<Record<RaceDistance, number>>;
  planned_race: RacePlan | null;
};

export function raceClock(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const seconds = Math.round(value);
  return `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
function parseClock(value: string): number | null {
  const parts = value.trim().split(":");
  if (
    parts.length < 2 ||
    parts.length > 3 ||
    parts.some((p) => !/^\d+$/.test(p)) ||
    parts.slice(1).some((p) => Number(p) > 59)
  )
    return null;
  const seconds = parts.reduce((total, p) => total * 60 + Number(p), 0);
  return seconds >= 60 && seconds <= 172800 ? seconds : null;
}
const blank = (today: string) => ({
  name: "",
  race_date: today,
  distance: "5k" as RaceDistance,
  finish: "",
  timing: "chip" as Result["timing"],
  location: "",
  notes: "",
  activity_id: "",
});
const changeText = (seconds: number) =>
  seconds === 0
    ? "unchanged"
    : `${raceClock(Math.abs(seconds))} ${seconds < 0 ? "faster" : "slower"}`;

function UpcomingRace({
  plan,
  editor,
  setEditor,
  goalSeconds,
  today,
  imperial,
  editable,
  onChange,
}: {
  plan: RacePlan | null;
  editor: RacePlanEditor;
  setEditor: SetRacePlanEditor;
  goalSeconds?: number;
  today: string;
  imperial: boolean;
  editable: boolean;
  onChange: (plan: RacePlan | null) => void;
}) {
  const { draft, saving, error, message } = editor;
  const setDraft = (draft: RacePlan | null) =>
    setEditor((current) => ({ ...current, draft, error: "", message: "" }));
  // Compare calendar dates from the profile timezone without browser timezone or DST offsets.
  const daysLeft = plan
    ? (Date.parse(`${plan.race_date}T00:00:00Z`) -
        Date.parse(`${today}T00:00:00Z`)) /
      86400000
    : 0;
  const distance = plan ? distances[plan.distance] : null;

  async function save(next: RacePlan | null) {
    setEditor((current) => ({
      ...current,
      saving: true,
      error: "",
      message: "",
    }));
    try {
      if (next) {
        const plan = await api<RacePlan>("/planned-race", {
          method: "PUT",
          body: JSON.stringify(next),
        });
        onChange(plan);
      } else {
        await api("/planned-race", { method: "DELETE" });
        onChange(null);
      }
      setEditor({
        draft: null,
        saving: false,
        error: "",
        message: next ? "Race plan saved." : "Race plan removed.",
      });
    } catch (e) {
      setEditor((current) => ({
        ...current,
        saving: false,
        error: (e as Error).message,
      }));
    }
  }

  return (
    <section
      className="card upcoming-race"
      aria-labelledby="upcoming-race-heading"
    >
      <h2 id="upcoming-race-heading">Upcoming race</h2>
      {plan && distance ? (
        <>
          <h3>{plan.name}</h3>
          <p className="hint">
            {dateLabel(plan.race_date, true)} · {distance.label}
          </p>
          <p className="stat-value">
            {daysLeft < 0
              ? "Race date passed"
              : daysLeft === 0
                ? "Race day"
                : `${daysLeft} ${daysLeft === 1 ? "day" : "days"} to go`}
          </p>
          <p className="hint">
            {goalSeconds
              ? `Goal pace ${pace(goalSeconds / (distance.meters / 1000), imperial)} /${imperial ? "mi" : "km"}`
              : `Set a ${distance.label} finish-time goal to see your goal pace.`}
          </p>
        </>
      ) : (
        <p className="hint">
          {editable
            ? "Add a race to see your countdown and goal pace."
            : "Switch to My Garmin to plan a race."}
        </p>
      )}
      {editable && error && (
        <div className="alert" role="alert">
          {error}
        </div>
      )}
      {editable && message && (
        <p className="hint" role="status">
          {message}
        </p>
      )}
      {editable &&
        (draft ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save(draft);
            }}
          >
            <div className="race-form">
              <label>
                Planned race name
                <input
                  required
                  maxLength={160}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  disabled={saving}
                />
              </label>
              <label>
                Planned race date
                <input
                  type="date"
                  required
                  min={
                    plan &&
                    plan.race_date < today &&
                    draft.race_date === plan.race_date
                      ? plan.race_date
                      : today
                  }
                  value={draft.race_date}
                  onChange={(e) =>
                    setDraft({ ...draft, race_date: e.target.value })
                  }
                  disabled={saving}
                />
              </label>
              <label>
                Planned race distance
                <select
                  value={draft.distance}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      distance: e.target.value as RaceDistance,
                    })
                  }
                  disabled={saving}
                >
                  {Object.entries(distances).map(([key, entry]) => (
                    <option key={key} value={key}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="race-plan-actions">
              <button className="button secondary" disabled={saving}>
                Save planned race
              </button>
              <button
                type="button"
                className="text-button"
                disabled={saving}
                onClick={() => setDraft(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="race-plan-actions">
            <button
              type="button"
              className="button secondary"
              disabled={saving}
              onClick={() => {
                setDraft(
                  plan ?? { name: "", race_date: today, distance: "5k" },
                );
              }}
            >
              {plan ? "Edit planned race" : "Plan a race"}
            </button>
            {plan && (
              <button
                type="button"
                className="text-button"
                disabled={saving}
                onClick={() => void save(null)}
              >
                Remove planned race
              </button>
            )}
          </div>
        ))}
    </section>
  );
}

export default function Races({
  source,
  data,
  imperial,
  today,
  planVersion,
  planEditor,
  setPlanEditor,
  onPlanChanged,
}: {
  source: Source;
  data: Dashboard;
  imperial: boolean;
  today: string;
  planVersion: number;
  planEditor: RacePlanEditor;
  setPlanEditor: SetRacePlanEditor;
  onPlanChanged: () => void;
}) {
  const [races, setRaces] = useState<RaceData | null>(null);
  const [selected, setSelected] = useState<RaceDistance>(() => {
    const saved = localStorage.getItem(`nowhere-race-distance-${source}`);
    return saved && Object.prototype.hasOwnProperty.call(distances, saved)
      ? (saved as RaceDistance)
      : "5k";
  });
  useEffect(() => {
    localStorage.setItem(`nowhere-race-distance-${source}`, selected);
  }, [source, selected]);
  const [form, setForm] = useState(() => blank(today));
  const [editing, setEditing] = useState<string | null>(null);
  const [goal, setGoal] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [version, setVersion] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const isLive = source === "live";
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ source, end: data.end });
    if (data.timeframe !== "all") query.set("start", data.start);
    setError("");
    api<RaceData>(`/races?${query}`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setRaces(result);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => controller.abort();
  }, [source, data, version, planVersion]);
  const savedGoal = races?.goals[selected];
  useEffect(() => {
    setGoal(savedGoal ? raceClock(savedGoal) : "");
  }, [savedGoal, selected]);
  const chosen = distances[selected];
  const history =
    races?.history
      .filter((p) => p.times[selected] != null)
      .map((p) => ({ ...p, seconds: p.times[selected]! })) ?? [];
  const bests = Object.keys(distances).map((key) => {
    const distance = key as RaceDistance;
    const results =
      races?.results.filter(
        (r) => r.distance === distance && r.timing !== "manual",
      ) ?? [];
    return {
      distance,
      result: [...results].sort((a, b) => a.time_seconds - b.time_seconds)[0],
    };
  });
  async function submitResult(e: React.FormEvent) {
    e.preventDefault();
    const seconds = parseClock(form.finish);
    if (!seconds) {
      setError(
        "Enter a finish time as HH:MM:SS or MM:SS, between one minute and 48 hours.",
      );
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const { finish: _finish, ...fields } = form;
      await api(editing ? `/races/${encodeURIComponent(editing)}` : "/races", {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify({
          ...fields,
          activity_id: form.activity_id || null,
          time_seconds: seconds,
        }),
      });
      setForm(blank(today));
      setEditing(null);
      setVersion((v) => v + 1);
      setMessage("Official race result saved locally.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function saveGoal(e: React.FormEvent) {
    e.preventDefault();
    const seconds = parseClock(goal);
    if (!seconds) {
      setError(
        "Enter a goal as HH:MM:SS or MM:SS, between one minute and 48 hours.",
      );
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api(`/race-goals/${selected}`, {
        method: "PUT",
        body: JSON.stringify({ time_seconds: seconds }),
      });
      setVersion((v) => v + 1);
      setMessage("Race goal saved.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  function exportRaces() {
    const rows = [
      [
        "Race",
        "Date",
        "Distance",
        "Finish time",
        "Timing",
        "Location",
        "Notes",
      ],
      ...(races?.results ?? []).map((r) => [
        r.name,
        r.race_date,
        distances[r.distance].label,
        raceClock(r.time_seconds),
        r.timing,
        r.location,
        r.notes,
      ]),
    ];
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], {
        type: "text/csv;charset=utf-8",
      }),
    );
    link.download = "nowhere-race-results.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <div className="race-page">
      {error && (
        <div className="alert" role="alert">
          {error}
          <button
            type="button"
            className="text-button"
            onClick={() => setVersion((v) => v + 1)}
          >
            Retry loading
          </button>
        </div>
      )}
      {message && (
        <p role="status" className="hint">
          {message}
        </p>
      )}
      {races && (
        <UpcomingRace
          plan={races.planned_race}
          editor={planEditor}
          setEditor={setPlanEditor}
          goalSeconds={
            races.planned_race
              ? races.goals[races.planned_race.distance]
              : undefined
          }
          today={today}
          imperial={imperial}
          editable={isLive}
          onChange={(planned_race) => {
            setRaces((current) => current && { ...current, planned_race });
            onPlanChanged();
          }}
        />
      )}
      <div className="filter-row">
        <button
          type="button"
          className="button secondary"
          disabled={!isLive || refreshing}
          onClick={async () => {
            setRefreshing(true);
            setError("");
            setMessage("");
            try {
              await api("/race-predictions/refresh", { method: "POST" });
              setVersion((v) => v + 1);
              setMessage(
                "Latest available Garmin prediction saved. Select a timeframe including its date to view it.",
              );
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setRefreshing(false);
            }
          }}
        >
          <RefreshCw size={15} className={refreshing ? "spin" : undefined} />
          {refreshing ? "Refreshing predictions…" : "Refresh predictions"}
        </button>
        <span className="hint">
          Refresh only race predictions without importing your full history.
        </span>
      </div>
      <p className="analysis-note">
        Garmin estimates are saved during sync. Historical estimates cannot be
        backfilled through the current MCP tool. Training estimates do not
        guarantee a race result; course, weather and pacing matter.
      </p>
      <div className="race-distance-selector">
        <span className="eyebrow">EXPLORE A RACE DISTANCE</span>
        <div
          className="segmented"
          role="group"
          aria-label="Prediction and goal distance"
        >
          {(Object.keys(distances) as RaceDistance[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={selected === key}
              className={selected === key ? "active" : ""}
              onClick={() => setSelected(key)}
            >
              {distances[key].label}
            </button>
          ))}
        </div>
        <p className="hint">
          Choose a distance to change the prediction chart and finish-time goal.
          Each distance has its own saved goal.
        </p>
      </div>
      <div className="stats-grid">
        {(Object.keys(distances) as RaceDistance[]).map((key) => {
          const point = races?.latest_by_distance[key] ?? races?.latest;
          const seconds = point?.times[key];
          const target = races?.goals[key];
          return (
            <section
              key={key}
              className={`card race-prediction ${key === selected ? "selected" : ""}`}
            >
              <button
                className="race-distance"
                aria-label={`View ${distances[key].label} prediction`}
                type="button"
                aria-pressed={selected === key}
                onClick={() => setSelected(key)}
              >
                {distances[key].label}
              </button>
              <div className="stat-value">{raceClock(seconds)}</div>
              <p className="hint">
                {seconds
                  ? `${pace(seconds / (distances[key].meters / 1000), imperial)} /${imperial ? "mi" : "km"}`
                  : "No Garmin prediction recorded"}
              </p>
              <p className="hint">
                {point?.date
                  ? `${point.date_basis === "garmin" ? "Garmin date" : "Observed"}: ${dateLabel(point.date)}`
                  : seconds
                    ? "Date not supplied by Garmin"
                    : "Sync to collect available estimates"}
              </p>
              {target && (
                <p className="hint">
                  Goal {raceClock(target)}
                  {seconds != null
                    ? seconds === target
                      ? " · Matches goal"
                      : ` · ${changeText(seconds - target)} than goal`
                    : ""}
                </p>
              )}
            </section>
          );
        })}
      </div>
      {!races && !error && <p role="status">Loading race predictions…</p>}
      <section className="card">
        <div className="card-heading">
          <div>
            <div className="eyebrow">FITNESS IN PERSPECTIVE</div>
            <h2>
              {chosen.label} prediction history{" "}
              <MetricInfo metric="Race predictions" />
            </h2>
            <p>Selected timeframe · lower finish time means faster</p>
          </div>
        </div>
        {history.length > 0 ? (
          <>
            <div
              className="analysis-chart"
              role="img"
              aria-label={`${chosen.label} predicted finish times over time`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={history}>
                  <CartesianGrid vertical={false} stroke="var(--line)" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(v) => dateLabel(v)}
                    tick={{ fill: "var(--muted)", fontSize: 11 }}
                  />
                  <YAxis
                    domain={["dataMin - 60", "dataMax + 60"]}
                    tickFormatter={raceClock}
                    width={82}
                    tick={{ fill: "var(--muted)", fontSize: 11 }}
                  />
                  <Tooltip
                    formatter={(v) => [
                      raceClock(Number(v)),
                      "Predicted finish",
                    ]}
                    labelFormatter={(v) => dateLabel(String(v), true)}
                    contentStyle={{
                      background: "var(--surface)",
                      border: "1px solid var(--line)",
                      borderRadius: 10,
                      color: "var(--text)",
                    }}
                  />
                  <Area
                    type="linear"
                    dataKey="seconds"
                    stroke="var(--chart-running)"
                    fill="var(--accent-soft)"
                    dot={{ r: 3 }}
                    isAnimationActive={!reducedMotion}
                    animationDuration={480}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <p className="hint">
              {history.length} recorded{" "}
              {history.length === 1
                ? "estimate. Sync on later dates to build a trend."
                : `estimates · ${changeText(history[history.length - 1].seconds - history[0].seconds)} from the first to last point.`}
            </p>
            <details className="chart-data">
              <summary>View prediction history as a table</summary>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Predicted finish</th>
                      <th>Pace</th>
                      <th>Date source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((p) => (
                      <tr key={p.date}>
                        <td>{dateLabel(p.date!, true)}</td>
                        <td>{raceClock(p.seconds)}</td>
                        <td>
                          {pace(p.seconds / (chosen.meters / 1000), imperial)} /
                          {imperial ? "mi" : "km"}
                        </td>
                        <td>
                          {p.date_basis === "garmin"
                            ? "Garmin"
                            : "Observed during sync"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        ) : (
          <p className="hint">
            No saved {chosen.label} predictions in this timeframe. Try All time
            or sync your Garmin data. Device/account support varies.
          </p>
        )}
      </section>
      <div className="two-column">
        <section className="card">
          <div className="card-heading">
            <h2>{chosen.label} finish-time goal</h2>
            <select
              aria-label="Goal race distance"
              value={selected}
              onChange={(e) => setSelected(e.target.value as RaceDistance)}
            >
              {(Object.keys(distances) as RaceDistance[]).map((key) => (
                <option key={key} value={key}>
                  {distances[key].label}
                </option>
              ))}
            </select>
          </div>
          <form onSubmit={saveGoal}>
            <label>
              Target finish time
              <input
                aria-label="Target finish time"
                required
                placeholder="00:23:00"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                disabled={!isLive}
              />
            </label>
            <p className="hint">
              HH:MM:SS or MM:SS · target pace{" "}
              {parseClock(goal)
                ? `${pace(parseClock(goal)! / (chosen.meters / 1000), imperial)} /${imperial ? "mi" : "km"}`
                : "—"}
            </p>
            <button className="button secondary" disabled={!isLive || saving}>
              <Save size={15} />
              Save goal
            </button>
            {isLive && races?.goals[selected] && (
              <button
                type="button"
                className="text-button"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  setError("");
                  try {
                    await api(`/race-goals/${selected}`, { method: "DELETE" });
                    setVersion((v) => v + 1);
                    setMessage("Race goal cleared.");
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                Clear goal
              </button>
            )}
          </form>
        </section>
        <section className="card">
          <div className="card-heading">
            <h2>
              Official personal bests{" "}
              <MetricInfo metric="Official race results" />
            </h2>
          </div>
          <dl className="metric-grid">
            {bests.map(({ distance, result }) => (
              <div key={distance}>
                <dt>{distances[distance].label}</dt>
                <dd>{result ? raceClock(result.time_seconds) : "—"}</dd>
                {result && (
                  <p className="hint">
                    {result.name} · {dateLabel(result.race_date)} ·{" "}
                    {result.timing} time
                  </p>
                )}
              </div>
            ))}
          </dl>
          <p className="hint">
            Fastest chip or gun result from your complete local race log.
            Self-timed results remain in the log but are excluded from official
            personal bests.
          </p>
        </section>
      </div>
      <section className="card">
        <div className="card-heading">
          <h2>{editing ? "Edit official race" : "Log an official race"}</h2>
        </div>
        {!isLive ? (
          <p className="hint">
            These are illustrative demo records. Select My Garmin to log your
            own races and set goals.
          </p>
        ) : (
          <form onSubmit={submitResult}>
            <div className="profile-grid race-form">
              <label>
                Race name
                <input
                  required
                  maxLength={160}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </label>
              <label>
                Race date
                <input
                  required
                  type="date"
                  min="1970-01-01"
                  max={today}
                  value={form.race_date}
                  onChange={(e) =>
                    setForm({ ...form, race_date: e.target.value })
                  }
                />
              </label>
              <label>
                Race distance
                <select
                  aria-label="Race distance"
                  value={form.distance}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      distance: e.target.value as RaceDistance,
                    })
                  }
                >
                  {Object.entries(distances).map(([key, value]) => (
                    <option key={key} value={key}>
                      {value.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Official finish time
                <input
                  required
                  aria-label="Official finish time"
                  placeholder="HH:MM:SS or MM:SS"
                  value={form.finish}
                  onChange={(e) => setForm({ ...form, finish: e.target.value })}
                />
              </label>
              <label>
                Timing type
                <select
                  aria-label="Timing type"
                  value={form.timing}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      timing: e.target.value as Result["timing"],
                    })
                  }
                >
                  <option value="chip">Official chip time</option>
                  <option value="gun">Official gun time</option>
                  <option value="manual">Manual / self-timed</option>
                </select>
              </label>
              <label>
                Location (optional)
                <input
                  maxLength={120}
                  value={form.location}
                  onChange={(e) =>
                    setForm({ ...form, location: e.target.value })
                  }
                />
              </label>
              <label>
                Link a Garmin run (optional)
                <select
                  aria-label="Link a Garmin run"
                  value={form.activity_id}
                  onChange={(e) => {
                    const activity = data.activities.find(
                      (a) => a.id === e.target.value,
                    );
                    setForm({
                      ...form,
                      activity_id: e.target.value,
                      ...(activity
                        ? {
                            name: activity.name,
                            race_date: activity.start_time.slice(0, 10),
                            finish: raceClock(activity.duration_seconds),
                          }
                        : {}),
                    });
                  }}
                >
                  <option value="">No linked activity</option>
                  {form.activity_id &&
                    !data.activities.some((a) => a.id === form.activity_id) && (
                      <option value={form.activity_id}>
                        Previously linked activity (outside selected timeframe)
                      </option>
                    )}
                  {data.activities
                    .filter((a) => a.sport === "running")
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {dateLabel(a.start_time)} · {a.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Notes (optional)
                <textarea
                  maxLength={2000}
                  rows={3}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </label>
            </div>
            <p className="hint">
              Enter the event’s official distance and finish time; GPS distance
              and Garmin activity time may differ. Linking fills activity
              details as a starting point. Wider date filters show more runs.
              Saved results stay local and do not change Garmin Connect.
            </p>
            <div className="filter-row">
              <button className="button primary" disabled={saving}>
                <Flag size={15} />
                {saving
                  ? "Saving…"
                  : editing
                    ? "Update race result"
                    : "Save race result"}
              </button>
              {editing && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    setEditing(null);
                    setForm(blank(today));
                  }}
                >
                  Cancel editing
                </button>
              )}
            </div>
          </form>
        )}
      </section>
      <section className="card">
        <div className="card-heading">
          <div>
            <h2>Race results</h2>
            <p>
              Complete local race log · comparisons use the closest saved
              prediction on or before race day
            </p>
          </div>
          <button
            className="button secondary"
            disabled={!races?.results.length}
            onClick={exportRaces}
          >
            <Download size={15} />
            Export race log
          </button>
        </div>
        {races?.results.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Race</th>
                  <th>Distance</th>
                  <th>Finish</th>
                  <th>Pace</th>
                  <th>Prediction comparison</th>
                  {isLive && <th>Manage</th>}
                </tr>
              </thead>
              <tbody>
                {races.results.map((r) => {
                  const predicted = r.prediction?.times[r.distance];
                  return (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.name}</strong>
                        <small className="block">
                          {dateLabel(r.race_date)}
                          {r.location ? ` · ${r.location}` : ""}
                        </small>
                        {r.notes && (
                          <details>
                            <summary>Notes</summary>
                            <p>{r.notes}</p>
                          </details>
                        )}
                      </td>
                      <td>{distances[r.distance].label}</td>
                      <td>
                        {raceClock(r.time_seconds)}
                        <small className="block">
                          {r.timing === "manual"
                            ? "Self-timed"
                            : `${r.timing} time`}
                        </small>
                      </td>
                      <td>
                        {pace(
                          r.time_seconds /
                            (distances[r.distance].meters / 1000),
                          imperial,
                        )}{" "}
                        /{imperial ? "mi" : "km"}
                      </td>
                      <td>
                        {predicted ? (
                          <>
                            {changeText(r.time_seconds - predicted)}
                            <small className="block">
                              Compared with {raceClock(predicted)} ·{" "}
                              {dateLabel(r.prediction!.date!)} ·{" "}
                              {r.prediction!.date_basis === "garmin"
                                ? "Garmin date"
                                : "observed date"}
                            </small>
                          </>
                        ) : (
                          "No earlier saved prediction"
                        )}
                      </td>
                      {isLive && (
                        <td>
                          <button
                            className="text-button"
                            onClick={() => {
                              setEditing(r.id);
                              setForm({
                                name: r.name,
                                race_date: r.race_date,
                                distance: r.distance,
                                finish: raceClock(r.time_seconds),
                                timing: r.timing,
                                location: r.location,
                                notes: r.notes,
                                activity_id: r.activity_id ?? "",
                              });
                            }}
                          >
                            Edit
                          </button>
                          {confirmDelete === r.id ? (
                            <>
                              <button
                                className="text-button"
                                disabled={saving}
                                onClick={async () => {
                                  setSaving(true);
                                  try {
                                    await api(
                                      `/races/${encodeURIComponent(r.id)}`,
                                      { method: "DELETE" },
                                    );
                                    setVersion((v) => v + 1);
                                    setConfirmDelete(null);
                                    if (editing === r.id) {
                                      setEditing(null);
                                      setForm(blank(today));
                                    }
                                  } catch (e) {
                                    setError((e as Error).message);
                                  } finally {
                                    setSaving(false);
                                  }
                                }}
                              >
                                Confirm delete
                              </button>
                              <button
                                className="text-button"
                                onClick={() => setConfirmDelete(null)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              className="text-button"
                              onClick={() => setConfirmDelete(r.id)}
                            >
                              Delete
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="hint">
            No official results logged yet. Add one above to start tracking your
            race performances.
          </p>
        )}
        <p className="hint">
          A same-day prediction may have been captured after the race. Old
          predictions can be stale; dates are shown so you can judge the
          comparison.
        </p>
      </section>
    </div>
  );
}
