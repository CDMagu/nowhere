import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { weightFactor } from "./measurements";
import type { Source } from "./types";
import { api, dateLabel, fmt } from "./utils";
import { StrengthFilters, StrengthHeatmap } from "./StrengthHeatmap";
import {
  daysInPeriod,
  includedSets,
  kg,
  loadBases,
  loadKinds,
  shiftDate,
  statusLabels,
  workoutURL,
  type Filters,
  type SetEntry,
  type StrengthData,
  type Workout,
} from "./strengthData";

type OpenWorkout = (id: string, setId?: string) => void;

function metric({ set }: SetEntry) {
  const load = kg(set);
  const timed = set.seconds !== null && set.seconds > 0 && !set.reps;
  if (
    (set.load_kind === "added" || set.load_kind === "assistance") &&
    load !== null
  ) {
    const basis = `${set.load_kind}:${set.load_basis}`;
    if (timed) return `seconds:${basis}:${load.toFixed(3)}`;
    if (set.reps) return `load:${basis}`;
  }
  if (timed && (load === null || load === 0)) return "seconds";
  if (set.load_kind === "bodyweight" && set.reps !== null) return "reps";
  return "";
}

function metricLabel(value: string, unit: "kg" | "lb" | "st") {
  if (value === "seconds") return "Timed sets";
  if (value === "reps") return "Bodyweight reps";
  const [, kind, basis, load] = value.split(":");
  const label = `${loadKinds[kind as keyof typeof loadKinds]} · ${loadBases[basis as keyof typeof loadBases]}`;
  return load === undefined
    ? label
    : `Timed sets · ${fmt(Number(load) * weightFactor(unit), 1)} ${unit} · ${label}`;
}

function Progression({
  all,
  start,
  end,
  onOpen,
  weightUnit,
}: {
  all: SetEntry[];
  start: string;
  end: string;
  onOpen: OpenWorkout;
  weightUnit: "kg" | "lb" | "st";
}) {
  const modes = [...new Set(all.map(metric).filter(Boolean))];
  const [chosenMode, setChosenMode] = useState("");
  const mode = modes.includes(chosenMode) ? chosenMode : modes[0];
  const loaded = mode?.startsWith("load:");
  const assistance = loaded && mode.includes(":assistance:");
  const timed = mode?.startsWith("seconds");
  const comparable = all.filter((entry) => mode && metric(entry) === mode);
  const repCounts = [
    ...new Set(comparable.map(({ set }) => set.reps ?? 0)),
  ].sort((a, b) => a - b);
  const [repChoice, setRepChoice] = useState<number>();
  const reps =
    repChoice !== undefined && repCounts.includes(repChoice)
      ? repChoice
      : repCounts[0];
  const sameMetric = loaded
    ? comparable.filter(({ set }) => set.reps === reps)
    : comparable;
  const value = ({ set }: SetEntry) =>
    loaded
      ? kg(set)! * weightFactor(weightUnit)
      : timed
        ? set.seconds!
        : set.reps!;
  const better = (left: SetEntry, right: SetEntry) =>
    assistance ? value(left) < value(right) : value(left) > value(right);
  const best = (items: SetEntry[]) =>
    items.reduce<SetEntry | undefined>(
      (top, item) => (!top || better(item, top) ? item : top),
      undefined,
    );
  const period = sameMetric.filter(
    ({ workout }) => start <= workout.date && workout.date <= end,
  );
  const periodBest = best(period);
  const allTimeBest = best(sameMetric);
  const unit = loaded ? weightUnit : timed ? "s" : "reps";
  const recent = [
    ...new Map(
      all
        .filter(({ workout }) => workout.date <= end)
        .map(({ workout }) => [workout.id, workout]),
    ).values(),
  ].slice(0, 2);
  const bestByDay = new Map<string, SetEntry>();
  for (const entry of period) {
    const previous = bestByDay.get(entry.workout.date);
    if (!previous || better(entry, previous))
      bestByDay.set(entry.workout.date, entry);
  }
  const highest = Math.max(1, ...[...bestByDay.values()].map(value));
  return (
    <>
      {recent.map((session, index) => (
        <section
          key={session.id}
          aria-label={
            index === 0
              ? "Latest included workout"
              : "Previous included workout"
          }
        >
          <h4>
            {index === 0
              ? "Latest included workout"
              : "Previous included workout"}{" "}
            · {dateLabel(session.date, true)}
          </h4>
          <ul className="strength-set-links">
            {all
              .filter(({ workout }) => workout.id === session.id)
              .map(({ workout, set }) => (
                <li key={set.id}>
                  <button
                    className="text-button"
                    onClick={() => onOpen(workout.id, set.id)}
                  >
                    Set {workout.sets.indexOf(set) + 1} ·{" "}
                    {[
                      set.reps === null ? null : `${set.reps} reps`,
                      set.seconds === null ? null : `${fmt(set.seconds)} s`,
                      set.load === null
                        ? loadKinds[set.load_kind]
                        : `${set.load} ${set.unit}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </button>
                </li>
              ))}
          </ul>
        </section>
      ))}
      {!modes.length ? (
        <p className="hint">
          No comparable measurements for this exercise under the current set
          filters.
        </p>
      ) : (
        <>
          <div className="strength-controls">
            <label>
              Compare by
              <select
                value={mode}
                onChange={(event) => setChosenMode(event.target.value)}
              >
                {modes.map((item) => (
                  <option key={item} value={item}>
                    {metricLabel(item, weightUnit)}
                  </option>
                ))}
              </select>
            </label>
            {loaded && (
              <label>
                Rep count
                <select
                  value={reps}
                  onChange={(event) => setRepChoice(Number(event.target.value))}
                >
                  {repCounts.map((item) => (
                    <option key={item} value={item}>
                      {item} reps
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="strength-bests">
            {(
              [
                ["Period best", periodBest],
                ["All-time best", allTimeBest],
              ] as const
            ).map(([label, entry]) => (
              <div key={label}>
                <h4>{label}</h4>
                {entry ? (
                  <button
                    className="text-button"
                    onClick={() => onOpen(entry.workout.id, entry.set.id)}
                  >
                    {fmt(value(entry), loaded ? 1 : 0)} {unit} ·{" "}
                    {dateLabel(entry.workout.date, true)}
                  </button>
                ) : (
                  <p className="hint">No qualifying sets</p>
                )}
              </div>
            ))}
          </div>
          {bestByDay.size > 0 && (
            <details open>
              <summary>Best sets by day</summary>
              <ul className="strength-weekly">
                {[...bestByDay].map(([day, entry]) => (
                  <li key={day}>
                    <button
                      className="text-button"
                      onClick={() => onOpen(entry.workout.id, entry.set.id)}
                    >
                      {dateLabel(day, true)}
                    </button>
                    <meter
                      min={0}
                      max={highest}
                      value={value(entry)}
                      aria-label={`Best on ${dateLabel(day, true)}`}
                    />
                    <strong>
                      {fmt(value(entry), loaded ? 1 : 0)} {unit}
                    </strong>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </>
  );
}

function ImportHistory({
  workouts,
  start,
  end,
  refresh,
}: {
  workouts: Workout[];
  start: string;
  end: string;
  refresh: () => void;
}) {
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(end);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stopRequested = useRef(false);
  useEffect(
    () => () => {
      stopRequested.current = true;
    },
    [],
  );
  const candidates = workouts.filter(
    (item) =>
      from <= item.date &&
      item.date <= to &&
      ["pending", "failed"].includes(item.status),
  );
  async function run(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    setStopping(false);
    stopRequested.current = false;
    let completed = 0;
    let failed = 0;
    try {
      for (const workout of candidates) {
        if (stopRequested.current) break;
        setStatus(`Checked ${completed} of ${candidates.length} workouts…`);
        const result = await api<Workout>(workoutURL(workout.id) + "/import", {
          method: "POST",
        });
        completed++;
        if (result.status === "failed") failed++;
      }
      setStatus(
        `${stopRequested.current ? "Stopped after checking" : "Checked"} ${completed} workout${completed === 1 ? "" : "s"}${failed ? ` · ${failed} failed and can be retried` : ""}.`,
      );
    } catch (e) {
      setError(
        `Stopped after ${completed} of ${candidates.length} workouts. ${(e as Error).message}`,
      );
      setStatus("");
    } finally {
      refresh();
      setBusy(false);
    }
  }
  return (
    <details className="strength-import">
      <summary>Import strength history</summary>
      <form className="strength-controls" onSubmit={(event) => void run(event)}>
        <label>
          Import from
          <input
            type="date"
            value={from}
            max={to}
            onChange={(event) => setFrom(event.target.value)}
            required
            disabled={busy}
          />
        </label>
        <label>
          Import through
          <input
            type="date"
            value={to}
            min={from}
            onChange={(event) => setTo(event.target.value)}
            required
            disabled={busy}
          />
        </label>
        <button
          className="button secondary"
          disabled={busy || !candidates.length || !from || !to || from > to}
          type="submit"
        >
          {candidates.some((item) => item.status === "failed")
            ? "Import or retry"
            : "Import sets"}{" "}
          ({candidates.length})
        </button>
        {busy && (
          <button
            className="button secondary"
            disabled={stopping}
            onClick={() => {
              setStopping(true);
              stopRequested.current = true;
            }}
            type="button"
          >
            Stop after this workout
          </button>
        )}
      </form>
      <p className="hint">
        Uses strength workout summaries already imported from Garmin.
      </p>
      {status && <p role="status">{status}</p>}
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
    </details>
  );
}

function coverage(workouts: Workout[]) {
  const total = workouts.filter((workout) => workout.sets.length).length;
  const pending = workouts.filter(
    (workout) => workout.status === "pending",
  ).length;
  const failed = workouts.filter(
    (workout) => workout.status === "failed",
  ).length;
  const empty = workouts.filter((workout) => workout.status === "empty").length;
  return `${total} of ${workouts.length} workouts have sets · ${pending} pending · ${empty} returned empty · ${failed} failed`;
}

export default function Strength({
  source,
  start,
  end,
  timeframe,
  version,
  onOpen,
  exercise,
  onExercise,
  onInspectExercise,
  focusProgression,
  onProgressionFocused,
  filters,
  onFilters,
  weightUnit,
}: {
  source: Source;
  start: string;
  end: string;
  timeframe: string;
  version: string;
  onOpen: OpenWorkout;
  exercise: string;
  onExercise: (key: string) => void;
  onInspectExercise: (key: string) => void;
  focusProgression: boolean;
  onProgressionFocused: () => void;
  filters: Filters;
  onFilters: (filters: Filters) => void;
  weightUnit: "kg" | "lb" | "st";
}) {
  const [data, setData] = useState<StrengthData>();
  const progressionSelect = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (focusProgression && progressionSelect.current) {
      progressionSelect.current.focus();
      onProgressionFocused();
    }
  }, [data, focusProgression, onProgressionFocused]);
  const [error, setError] = useState("");
  const [catalogueBusy, setCatalogueBusy] = useState(false);
  const [catalogueMessage, setCatalogueMessage] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api<StrengthData>(`/strength?source=${source}`, {
      signal: controller.signal,
    })
      .then(setData)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [source, version, refresh]);
  const workouts = data?.workouts ?? [];
  const all = useMemo(
    () => includedSets(data?.workouts ?? [], filters),
    [data, filters],
  );
  const choices = new Map<string, string>();
  for (const workout of workouts) {
    for (const set of workout.sets) {
      if (set.exercise) choices.set(set.exercise, set.label);
    }
  }
  const selected = choices.has(exercise) ? exercise : "";
  const tags = [
    ...new Set(
      workouts.flatMap((workout) => workout.sets.flatMap((set) => set.tags)),
    ),
  ].sort();
  const days = daysInPeriod(start, end);
  const previousStart = shiftDate(start, -days);
  const previousEnd = shiftDate(start, -1);
  const inRange = (date: string, from: string, to: string) =>
    from <= date && date <= to;
  const currentWorkouts = workouts.filter((workout) =>
    inRange(workout.date, start, end),
  );
  const previousWorkouts = workouts.filter((workout) =>
    inRange(workout.date, previousStart, previousEnd),
  );
  async function updateCatalogue() {
    setCatalogueBusy(true);
    setError("");
    setCatalogueMessage("");
    try {
      const result = await api<{ count: number }>("/strength/catalogue", {
        method: "POST",
      });
      setCatalogueMessage(
        `Loaded ${result.count} exercise variants from Garmin.`,
      );
      setRefresh((value) => value + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCatalogueBusy(false);
    }
  }
  return (
    <div className="strength-layout">
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      {!data && !error && <p role="status">Loading strength history…</p>}
      {data && (
        <>
          <section className="card strength-card">
            <h2>Strength history</h2>
            <p>
              {dateLabel(start, true)} – {dateLabel(end, true)}
            </p>
            {source === "live" && (
              <>
                <ImportHistory
                  key={`${start}:${end}`}
                  workouts={workouts}
                  start={start}
                  end={end}
                  refresh={() => setRefresh((value) => value + 1)}
                />
                <details className="strength-import">
                  <summary>Exercise catalogue</summary>
                  <p className="hint">
                    {data.library_count} offline reference variants ·{" "}
                    {data.catalogue_count} downloaded variants.
                  </p>
                  <button
                    className="button secondary"
                    disabled={catalogueBusy}
                    onClick={() => void updateCatalogue()}
                  >
                    {catalogueBusy
                      ? "Loading catalogue…"
                      : data.catalogue_count
                        ? "Refresh Garmin exercise catalogue"
                        : "Load Garmin exercise catalogue"}
                  </button>
                  {catalogueMessage && <p role="status">{catalogueMessage}</p>}
                </details>
              </>
            )}
            {!workouts.length && (
              <p className="hint">
                Strength workouts appear here after activity sync. You can also
                classify an imported workout as strength in Activities.
              </p>
            )}
            <StrengthFilters value={filters} onChange={onFilters} tags={tags} />
            <StrengthHeatmap
              current={{
                title: "Selected period",
                start,
                end,
                days,
                entries: all.filter(({ workout }) =>
                  inRange(workout.date, start, end),
                ),
                coverage: coverage(currentWorkouts),
              }}
              previous={
                timeframe === "all"
                  ? undefined
                  : {
                      title: "Previous period",
                      start: previousStart,
                      end: previousEnd,
                      days,
                      entries: all.filter(({ workout }) =>
                        inRange(workout.date, previousStart, previousEnd),
                      ),
                      coverage: coverage(previousWorkouts),
                    }
              }
              regions={data.regions}
              onOpen={onOpen}
              onExercise={onInspectExercise}
            />
          </section>
          <section className="card strength-card" id="strength-progression">
            <h2>Exercise progression</h2>
            <label>
              Exercise variant
              <select
                ref={progressionSelect}
                value={selected}
                onChange={(event) => onExercise(event.target.value)}
              >
                <option value="">Choose an exercise</option>
                {[...choices]
                  .sort(([, a], [, b]) => a.localeCompare(b))
                  .map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                      {key.startsWith("custom:")
                        ? " · Custom"
                        : ` · ${key.split(":")[0].replaceAll("_", " ").toLowerCase()}`}
                    </option>
                  ))}
              </select>
            </label>
            {selected && (
              <Progression
                key={selected}
                all={all.filter(({ set }) => set.exercise === selected)}
                start={start}
                end={end}
                onOpen={onOpen}
                weightUnit={weightUnit}
              />
            )}
          </section>
          <section className="card strength-card">
            <h2>Workouts in this period</h2>
            {currentWorkouts.length ? (
              <ul className="strength-set-links">
                {currentWorkouts.map((workout) => (
                  <li key={workout.id}>
                    <button
                      className="text-button"
                      onClick={() => onOpen(workout.id)}
                    >
                      {workout.name} · {dateLabel(workout.date, true)}
                    </button>
                    <span className="hint">
                      {workout.sets.length} sets ·{" "}
                      {statusLabels[workout.status]}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">No strength workouts in this period.</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
