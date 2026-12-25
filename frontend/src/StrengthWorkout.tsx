import { useEffect, useId, useState, type FormEvent } from "react";
import type { Source } from "./types";
import { api, dateLabel, fmt } from "./utils";
import { StrengthFilters, StrengthHeatmap } from "./StrengthHeatmap";
import {
  classes,
  includedSets,
  loadBases,
  loadKinds,
  statusLabels,
  workoutURL,
  type Filters,
  type Mapping,
  type StrengthSet,
  type Workout,
} from "./strengthData";

const regionsRequest = "/strength/regions";
type Regions = Record<string, string>;
type Catalogue = Record<string, { label: string }>;

function setText(set: StrengthSet) {
  const load =
    set.load === null || set.load_kind === "bodyweight"
      ? loadKinds[set.load_kind]
      : `${set.load} ${set.unit} · ${loadKinds[set.load_kind]} · ${loadBases[set.load_basis]}`;
  return [
    set.reps === null ? null : `${set.reps} reps`,
    set.seconds === null ? null : `${fmt(set.seconds)} s`,
    load,
  ]
    .filter(Boolean)
    .join(" · ");
}

function SetEditor({
  set,
  catalogue,
  onSave,
  onCancel,
  busy,
}: {
  set?: StrengthSet;
  catalogue: Catalogue;
  onSave: (payload: object) => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const listId = useId();
  const [openedRevision] = useState(set?.revision);
  const values = new Map(
    Object.entries(catalogue).map(([key, entry]) => [
      `${entry.label} · ${key.split(":")[0].replaceAll("_", " ").toLowerCase()}`,
      key,
    ]),
  );
  const matched = [...values].find(([, key]) => key === set?.exercise)?.[0];
  const initial = matched ?? (set?.exercise ? set.label : "");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("exercise")).trim();
    const keepImported = name === initial && set?.exercise && !set.custom_name;
    const exercise = values.get(name) ?? (keepImported ? set.exercise : null);
    const numeric = (name: string) =>
      form.get(name) === "" ? null : Number(form.get(name));
    onSave({
      exercise,
      expected_revision: openedRevision,
      custom_name: exercise ? "" : name,
      reps: numeric("reps"),
      seconds: numeric("seconds"),
      load: numeric("load"),
      unit: form.get("unit"),
      load_kind: form.get("load_kind"),
      load_basis: form.get("load_basis"),
      classification: form.get("classification"),
      tags: String(form.get("tags")).split(","),
      excluded: form.has("excluded"),
    });
  }
  return (
    <form className="strength-editor" onSubmit={submit}>
      <h4>{set ? "Edit set" : "Add a set"}</h4>
      <div className="strength-editor-grid">
        <label className="strength-wide">
          Exercise
          <input
            name="exercise"
            list={listId}
            defaultValue={initial}
            required={!set}
            maxLength={240}
            placeholder="Find a variant or enter a custom name"
          />
          <datalist id={listId}>
            {[...values.keys()].sort().map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </label>
        <label>
          Reps
          <input
            name="reps"
            type="number"
            min={0}
            max={10000}
            defaultValue={set?.reps ?? ""}
          />
        </label>
        <label>
          Duration (seconds)
          <input
            name="seconds"
            type="number"
            min={0}
            max={86400}
            step="any"
            defaultValue={set?.seconds ?? ""}
          />
        </label>
        <label>
          Load
          <input
            name="load"
            type="number"
            min={0}
            max={5000}
            step="any"
            defaultValue={set?.load ?? ""}
          />
        </label>
        <label>
          Unit
          <select name="unit" defaultValue={set?.unit ?? "kg"}>
            <option>kg</option>
            <option>lb</option>
          </select>
        </label>
        <label>
          Load type
          <select name="load_kind" defaultValue={set?.load_kind ?? "unknown"}>
            {Object.entries(loadKinds).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Load basis
          <select
            name="load_basis"
            defaultValue={set?.load_basis ?? "unspecified"}
          >
            {Object.entries(loadBases).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Set classification
          <select
            name="classification"
            defaultValue={set?.classification ?? "working"}
          >
            {Object.entries(classes).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Tags (comma-separated)
          <input name="tags" defaultValue={set?.tags.join(", ")} />
        </label>
        <label className="strength-check">
          <input
            name="excluded"
            type="checkbox"
            defaultChecked={set?.excluded}
          />{" "}
          Exclude from analysis
        </label>
      </div>
      {set?.recorded && (
        <p className="hint">
          Garmin recorded {set.recorded.reps ?? "unknown"} reps
          {set.recorded_weight_grams === null
            ? " · unknown load"
            : ` · ${set.recorded_weight_grams} g`}
          {set.recorded.seconds === null ? "" : ` · ${set.recorded.seconds} s`}.
        </p>
      )}
      <div className="strength-controls">
        <button className="button primary" disabled={busy} type="submit">
          Save set
        </button>
        <button className="button secondary" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function MappingEditor({
  set,
  regions,
  onDone,
}: {
  set: StrengthSet;
  regions: Regions;
  onDone: () => Promise<void>;
}) {
  const [impact, setImpact] = useState<{
    sets: number;
    workouts: { id: string; name: string; date: string; sets: number }[];
  }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/strength/mapping?exercise=${encodeURIComponent(set.exercise ?? "")}`;
  useEffect(() => {
    const controller = new AbortController();
    api<NonNullable<typeof impact>>(path, { signal: controller.signal })
      .then(setImpact)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [path]);
  async function save(
    method: "PUT" | "DELETE",
    mapping?: Pick<Mapping, "primary" | "secondary">,
  ) {
    setError("");
    setBusy(true);
    try {
      await api(path, {
        method,
        body: mapping ? JSON.stringify(mapping) : undefined,
      });
      await onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="strength-editor"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const keys = Object.keys(regions);
        void save("PUT", {
          primary: keys.filter((key) => form.get(key) === "primary"),
          secondary: keys.filter((key) => form.get(key) === "secondary"),
        });
      }}
    >
      <h4>Muscle mapping for {set.label}</h4>
      {impact && (
        <details open>
          <summary>
            {impact.sets} sets across {impact.workouts.length} workouts affected
          </summary>
          <ul>
            {impact.workouts.map((workout) => (
              <li key={workout.id}>
                {workout.name} · {dateLabel(workout.date, true)} ·{" "}
                {workout.sets} sets
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="strength-editor-grid">
        {Object.entries(regions).map(([key, label]) => (
          <label key={key}>
            {label}
            <select
              name={key}
              defaultValue={
                set.mapping.primary.includes(key)
                  ? "primary"
                  : set.mapping.secondary.includes(key)
                    ? "secondary"
                    : ""
              }
            >
              <option value="">None</option>
              <option value="primary">Primary</option>
              <option value="secondary">Secondary</option>
            </select>
          </label>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="strength-controls">
        <button
          className="button primary"
          type="submit"
          disabled={!impact || busy}
        >
          Apply across history
        </button>
        {set.mapping.source === "user" && (
          <button
            className="button secondary"
            type="button"
            disabled={!impact || busy}
            onClick={() => void save("DELETE")}
          >
            Reset muscle mapping
          </button>
        )}
      </div>
    </form>
  );
}

async function importSets(
  path: string,
  update: (workout: Workout) => void,
  signal?: AbortSignal,
) {
  try {
    const workout = await api<Workout>(path + "/import", { method: "POST" });
    if (!signal?.aborted) update(workout);
  } catch (error) {
    // Fatal Garmin replies can update the cached status before returning an HTTP error.
    if (!signal?.aborted) {
      const cached = await api<Workout>(path + "?source=live", {
        signal,
      }).catch(() => undefined);
      if (cached && !signal?.aborted) update(cached);
    }
    throw error;
  }
}

export function StrengthWorkout({
  id,
  source,
  filters,
  setFilters,
  onChanged,
  focusedSet,
  onExercise,
}: {
  id: string;
  source: Source;
  filters: Filters;
  setFilters: (value: Filters) => void;
  onChanged: () => void;
  focusedSet?: string;
  onExercise: (key: string) => void;
}) {
  const [workout, setWorkout] = useState<Workout>();
  const [regions, setRegions] = useState<Regions>({});
  const [catalogue, setCatalogue] = useState<Catalogue>({});
  const [editor, setEditor] = useState<string>();
  const [mapping, setMapping] = useState<string>();
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = workoutURL(id);
  const query = `?source=${source}`;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      api<Workout>(path + query, { signal }),
      api<Regions>(regionsRequest, { signal }),
      source === "live"
        ? api<Catalogue>("/strength/catalogue" + query, { signal })
        : Promise.resolve({}),
    ])
      .then(async ([data, regionData, list]) => {
        if (signal.aborted) return;
        setWorkout(data);
        setRegions(regionData);
        setCatalogue(list);
        if (source === "live" && data.status === "pending") {
          setBusy(true);
          try {
            await importSets(path, setWorkout, signal);
          } finally {
            onChanged();
            if (!signal.aborted) setBusy(false);
          }
        }
      })
      .catch((e) => {
        if (!signal.aborted) setError(e.message);
      });
    return () => controller.abort();
    // The caller keys this component by source and workout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, query, source]);
  useEffect(() => {
    if (focusedSet && workout) jumpToSet(focusedSet);
  }, [focusedSet, workout]);

  function jumpToSet(setId: string) {
    const row = document.getElementById(`strength-set-${setId}`);
    row?.scrollIntoView({ block: "nearest" });
    row?.focus({ preventScroll: true });
  }
  async function mutate(method: string, suffix: string, payload?: object) {
    setBusy(true);
    setError("");
    try {
      if (suffix === "/import") {
        await importSets(path, setWorkout);
      } else {
        setWorkout(
          await api<Workout>(path + suffix, {
            method,
            body: payload ? JSON.stringify(payload) : undefined,
          }),
        );
      }
      setEditor(undefined);
      setSelected([]);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
      if (suffix === "/import") onChanged();
    } finally {
      setBusy(false);
    }
  }
  function bulk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void mutate("PUT", "/tags", {
      ids: selected,
      ...(form.get("classification") && {
        classification: form.get("classification"),
      }),
      ...(form.has("replace") && { tags: String(form.get("tags")).split(",") }),
    });
  }
  const exerciseChoices = { ...catalogue };
  for (const set of workout?.sets ?? []) {
    if (set.exercise && !set.custom_name)
      exerciseChoices[set.exercise] ??= { label: set.label };
  }
  const editing = workout?.sets.find((set) => set.id === editor);
  const mappingSet = workout?.sets.find((set) => set.id === mapping);
  return (
    <div className="strength-workout">
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      {!workout && !error && <p role="status">Loading strength workout…</p>}
      {workout && (
        <>
          <div className="strength-controls">
            <p className="hint" role="status">
              {busy ? "Updating sets…" : statusLabels[workout.status]}
              {workout.message && ` · ${workout.message}`}
            </p>
            {source === "live" && (
              <>
                <button
                  className="button secondary"
                  onClick={() => void mutate("POST", "/import")}
                  disabled={busy}
                >
                  {workout.status === "imported"
                    ? "Refresh Garmin sets"
                    : "Load Garmin sets"}
                </button>
                <button
                  className="button primary"
                  onClick={() => setEditor("new")}
                  disabled={busy}
                >
                  Add set
                </button>
              </>
            )}
          </div>
          {!!workout.sets.length && (
            <>
              <StrengthFilters
                value={filters}
                onChange={setFilters}
                tags={[...new Set(workout.sets.flatMap((set) => set.tags))]}
              />
              <StrengthHeatmap
                current={{
                  title: workout.name,
                  start: workout.date,
                  end: workout.date,
                  days: 1,
                  entries: includedSets([workout], filters),
                }}
                regions={regions}
                onOpen={(_, setId) => jumpToSet(setId)}
                onExercise={onExercise}
              />
            </>
          )}
          <h3>Workout sets</h3>
          {!workout.sets.length && (
            <p className="hint">This workout has no recorded sets.</p>
          )}
          {!!selected.length && (
            <form className="strength-editor strength-controls" onSubmit={bulk}>
              <strong>{selected.length} selected</strong>
              <label>
                Set classification
                <select name="classification">
                  <option value="">Keep existing</option>
                  {Object.entries(classes).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="strength-check">
                <input name="replace" type="checkbox" /> Replace tags
              </label>
              <label>
                New tags
                <input name="tags" placeholder="Comma-separated" />
              </label>
              <button
                className="button secondary"
                type="submit"
                disabled={busy}
              >
                Apply to selected sets
              </button>
            </form>
          )}
          {editor === "new" && (
            <SetEditor
              key="new"
              catalogue={exerciseChoices}
              busy={busy}
              onCancel={() => setEditor(undefined)}
              onSave={(body) => void mutate("PUT", "/sets/new", body)}
            />
          )}
          <ol className="strength-sets">
            {workout.sets.map((set, index) => (
              <li key={set.id} id={`strength-set-${set.id}`} tabIndex={-1}>
                <div className="strength-set-heading">
                  {source === "live" && (
                    <input
                      type="checkbox"
                      aria-label={`Select set ${index + 1}`}
                      checked={selected.includes(set.id)}
                      onChange={(event) =>
                        setSelected(
                          event.target.checked
                            ? [...selected, set.id]
                            : selected.filter((value) => value !== set.id),
                        )
                      }
                    />
                  )}
                  <strong>
                    {index + 1}. {set.label}
                  </strong>
                  <span>{setText(set)}</span>
                </div>
                <p className="hint">
                  {classes[set.classification]}
                  {set.tags.length ? ` · ${set.tags.join(", ")}` : ""}
                  {set.excluded ? " · Excluded" : ""}
                  {set.edited
                    ? ` · ${set.origin === "local" ? "Local set" : "Locally edited"}`
                    : ""}
                </p>
                <p className="hint">
                  {set.mapping.source === "unclassified" ? (
                    "Muscles unclassified"
                  ) : set.mapping.source === "user" ? (
                    "User muscle mapping"
                  ) : set.mapping.reference ? (
                    <a
                      href={set.mapping.reference}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {set.mapping.source === "garmin"
                        ? "Garmin catalogue mapping"
                        : "Verified library mapping"}
                    </a>
                  ) : (
                    "Exercise mapping"
                  )}
                </p>
                {set.conflict && (
                  <p className="alert">
                    {set.conflict === "overlap"
                      ? "Possible duplicate of a newly imported set."
                      : "This correction could not be matched to a Garmin set."}{" "}
                    Excluded until reviewed.
                  </p>
                )}
                <div className="strength-controls">
                  {source === "live" && (
                    <>
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() =>
                          setEditor(editor === set.id ? undefined : set.id)
                        }
                      >
                        Edit set {index + 1}
                      </button>
                      {set.exercise && (
                        <button
                          className="text-button"
                          onClick={() =>
                            setMapping(mapping === set.id ? undefined : set.id)
                          }
                        >
                          Map muscles
                        </button>
                      )}
                      {set.conflict && (
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() =>
                            void mutate(
                              "POST",
                              `/sets/${set.id}/keep?expected_revision=${set.revision}`,
                            )
                          }
                        >
                          Keep local set
                        </button>
                      )}
                      {set.edited && (
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() =>
                            void mutate(
                              "DELETE",
                              `/sets/${set.id}?expected_revision=${set.revision}`,
                            )
                          }
                        >
                          {set.origin === "garmin"
                            ? "Reset set"
                            : "Discard local set"}
                        </button>
                      )}
                    </>
                  )}
                  {set.exercise && (
                    <button
                      className="text-button"
                      onClick={() => onExercise(set.exercise!)}
                    >
                      View progression
                    </button>
                  )}
                </div>
                {editing?.id === set.id && (
                  <SetEditor
                    key={set.id}
                    set={set}
                    catalogue={exerciseChoices}
                    busy={busy}
                    onCancel={() => setEditor(undefined)}
                    onSave={(body) =>
                      void mutate("PUT", `/sets/${set.id}`, body)
                    }
                  />
                )}
                {mappingSet?.id === set.id && set.exercise && (
                  <MappingEditor
                    key={set.exercise}
                    set={set}
                    regions={regions}
                    onDone={async () => {
                      setWorkout(await api<Workout>(path + query));
                      setMapping(undefined);
                      onChanged();
                    }}
                  />
                )}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
