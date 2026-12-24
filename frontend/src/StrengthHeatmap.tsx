import { useState } from "react";
import { dateLabel, fmt } from "./utils";
import {
  classes,
  countRegions,
  weeklySeries,
  type Filters,
  type Role,
  type SetEntry,
} from "./strengthData";

// Coordinates describe the left half of an original body illustration.
// The opposite side mirrors the same region target in each view.
const silhouette =
  "M90 48 C81 48 75 43 74 33 L74 23 C74 13 81 8 90 8 C99 8 106 13 106 23 L106 33 C105 43 99 48 90 48 Z M90 49 L78 47 L72 55 L54 59 Q40 62 36 78 L26 114 L17 151 L9 169 Q6 177 12 179 L21 174 L29 158 L42 131 L51 103 L52 119 L49 149 Q46 173 50 196 L54 227 L53 246 L54 279 L50 294 Q48 302 60 302 L71 302 Q76 301 75 290 L77 252 L77 234 L83 205 L90 177 L97 205 L103 234 L103 252 L105 290 Q104 301 109 302 L120 302 Q132 302 130 294 L126 279 L127 246 L126 227 L130 196 Q134 173 131 149 L128 119 L129 103 L138 131 L151 158 L159 174 L168 179 Q174 177 171 169 L163 151 L154 114 L144 78 Q140 62 126 59 L108 55 L102 47 Z";

const regionsByView = {
  Front: {
    SHOULDERS: "M54 61 Q39 63 37 79 L44 88 L55 80 L62 64 Z",
    CHEST: "M65 63 L87 69 L87 97 Q70 102 55 86 Z",
    BICEPS: "M44 90 L53 84 L45 113 L34 127 L31 119 Z",
    FOREARM: "M33 130 L43 119 L38 135 L27 156 L18 153 L26 129 Z",
    ABS: "M76 101 L87 101 L87 151 L78 144 L72 123 Z",
    OBLIQUES: "M54 91 L68 101 L71 121 L76 143 L53 134 L56 116 Z",
    HIPS: "M53 137 L75 147 L86 157 L71 169 L51 157 Z",
    QUADS: "M52 161 L69 173 L79 190 L73 218 L64 232 L55 219 L51 192 Z",
    ADDUCTORS: "M73 169 L88 158 L88 174 L81 195 L79 204 L80 185 Z",
  },
  Back: {
    SHOULDERS: "M54 61 Q39 63 37 79 L44 88 L53 82 L62 64 Z",
    TRAPS: "M79 50 L87 53 L87 105 L68 93 L61 65 L72 58 Z",
    LATS: "M62 75 L66 95 L85 109 L76 134 L57 127 L55 95 Z",
    TRICEPS: "M44 90 L53 85 L45 113 L34 127 L31 119 Z",
    FOREARM: "M33 130 L43 119 L38 135 L27 156 L18 153 L26 129 Z",
    LOWER_BACK: "M78 135 L87 113 L87 151 L78 153 L62 145 L58 132 Z",
    GLUTES: "M57 146 L86 155 L87 170 Q75 189 56 176 L51 162 Z",
    ABDUCTORS: "M52 172 L57 181 L59 204 L58 221 L52 206 L49 185 Z",
    HAMSTRINGS: "M59 180 Q72 188 83 180 L76 212 L69 233 L61 221 Z",
    CALVES: "M58 237 L66 240 L73 237 L72 256 L67 272 L64 286 L57 286 L55 261 Z",
  },
};

function BodyFigure({
  counts,
  max,
  active,
  choose,
}: {
  counts: Record<string, number>;
  max: number;
  active: string;
  choose: (region: string) => void;
}) {
  return (
    <div className="strength-figures">
      {Object.entries(regionsByView).map(([view, shapes]) => (
        <figure key={view}>
          <svg viewBox="0 0 180 310" aria-hidden="true">
            <path d={silhouette} className="strength-silhouette" />
            {Object.entries(shapes).map(([region, d]) => (
              <g
                key={region}
                className={`strength-region ${active === region ? "selected" : ""}`}
                onClick={() => choose(region)}
              >
                <path
                  d={d}
                  style={{ fill: heatColour(counts[region] ?? 0, max) }}
                />
                <path
                  d={d}
                  transform="translate(180 0) scale(-1 1)"
                  style={{ fill: heatColour(counts[region] ?? 0, max) }}
                />
              </g>
            ))}
          </svg>
          <figcaption>{view}</figcaption>
        </figure>
      ))}
    </div>
  );
}

function heatColour(value: number, max: number) {
  if (!value) return "var(--strength-body-base)";
  const intensity = 22 + 78 * (value / max);
  return `color-mix(in srgb, var(--strength-heat) ${intensity}%, var(--strength-body-base))`;
}

function RegionList({
  regions,
  counts,
  max,
  selected,
  choose,
}: {
  regions: Record<string, string>;
  counts: Record<string, number>;
  max: number;
  selected: string;
  choose: (region: string) => void;
}) {
  return (
    <div
      className="strength-region-list"
      role="group"
      aria-label="Body regions"
    >
      {Object.entries(regions).map(([key, name]) => (
        <button
          type="button"
          key={key}
          aria-pressed={key === selected}
          onClick={() => choose(key)}
        >
          <span
            className="strength-swatch"
            style={{ background: heatColour(counts[key] ?? 0, max) }}
          />
          <span>{name}</span>
          <strong>
            {fmt(counts[key] ?? 0, Number.isInteger(counts[key] ?? 0) ? 0 : 1)}
          </strong>
        </button>
      ))}
    </div>
  );
}

export function StrengthFilters({
  value,
  onChange,
  tags,
}: {
  value: Filters;
  onChange: (filters: Filters) => void;
  tags: string[];
}) {
  return (
    <fieldset className="strength-filters">
      <legend>Include sets</legend>
      {Object.entries(classes).map(([key, label]) => {
        const classification = key as keyof typeof classes;
        const checked = value.classes.includes(classification);
        return (
          <label key={key}>
            <input
              type="checkbox"
              checked={checked}
              onChange={() =>
                onChange({
                  ...value,
                  classes: checked
                    ? value.classes.filter((entry) => entry !== classification)
                    : [...value.classes, classification],
                })
              }
            />
            {label}
          </label>
        );
      })}
      {(tags.length > 0 || value.tags.length > 0) && (
        <details>
          <summary>
            {value.tags.length
              ? `${value.tags.length} tag filters`
              : "All tags"}
          </summary>
          {["", ...new Set([...tags, ...value.tags.filter(Boolean)])].map(
            (tag) => (
              <label key={tag}>
                <input
                  type="checkbox"
                  checked={value.tags.includes(tag)}
                  onChange={(event) =>
                    onChange({
                      ...value,
                      tags: event.target.checked
                        ? [...value.tags, tag]
                        : value.tags.filter((item) => item !== tag),
                    })
                  }
                />
                {tag || "Untagged"}
              </label>
            ),
          )}
          <button
            type="button"
            className="text-button"
            onClick={() => onChange({ ...value, tags: [] })}
          >
            Show all tags
          </button>
        </details>
      )}
    </fieldset>
  );
}

interface Period {
  title: string;
  start: string;
  end: string;
  days: number;
  entries: SetEntry[];
  coverage?: string;
}

export function StrengthHeatmap({
  current,
  previous,
  regions,
  onOpen,
  onExercise,
}: {
  current: Period;
  previous?: Period;
  regions: Record<string, string>;
  onOpen: (id: string, setId: string) => void;
  onExercise?: (exercise: string) => void;
}) {
  const [role, setRole] = useState<Role>("primary");
  const [region, setRegion] = useState("");
  const [rate, setRate] = useState(false);
  const [compare, setCompare] = useState(false);
  const periods = compare && previous ? [current, previous] : [current];
  const useRate = rate && periods.length > 1;
  const panelCounts = periods.map((period) => {
    const counts = countRegions(period.entries, role);
    return useRate
      ? Object.fromEntries(
          Object.entries(counts).map(([key, count]) => [
            key,
            (count * 7) / period.days,
          ]),
        )
      : counts;
  });
  const max = Math.max(
    1,
    ...panelCounts.flatMap((counts) => Object.values(counts)),
  );
  return (
    <section className="strength-map" aria-label="Muscle heatmap">
      <h3>Muscle heatmap</h3>
      <div className="strength-controls">
        <label>
          Muscle involvement
          <select
            value={role}
            onChange={(event) => setRole(event.target.value as Role)}
          >
            <option value="primary">Primary</option>
            <option value="secondary">Secondary</option>
          </select>
        </label>
        {previous && (
          <label className="strength-check">
            <input
              type="checkbox"
              checked={compare}
              onChange={(event) => setCompare(event.target.checked)}
            />
            Compare previous period
          </label>
        )}
        {compare && previous && (
          <label className="strength-check">
            <input
              type="checkbox"
              checked={rate}
              onChange={(event) => setRate(event.target.checked)}
            />
            Sets per week
          </label>
        )}
      </div>
      <div className="strength-legend">
        <span>0</span>
        <div />
        <span>
          {fmt(max, useRate ? 1 : 0)} {useRate ? "sets per week" : "sets"}
        </span>
      </div>
      <p className="hint">
        A set can count toward multiple regions. Select a region to see its
        sets.
      </p>
      <div className="strength-map-layout">
        <div className="strength-map-panels">
          {periods.map((period, index) => {
            const unmapped = period.entries.filter(
              ({ set }) =>
                !set.mapping.primary.length && !set.mapping.secondary.length,
            );
            return (
              <section key={index} aria-label={period.title}>
                {periods.length > 1 && <h4>{period.title}</h4>}
                {period.coverage && <p className="hint">{period.coverage}</p>}
                <BodyFigure
                  counts={panelCounts[index]}
                  max={max}
                  active={region}
                  choose={setRegion}
                />
                <RegionList
                  regions={regions}
                  counts={panelCounts[index]}
                  max={max}
                  selected={region}
                  choose={setRegion}
                />
                <p className="hint">
                  {
                    period.entries.filter(
                      ({ set }) => set.classification === "working",
                    ).length
                  }{" "}
                  working ·{" "}
                  {
                    period.entries.filter(
                      ({ set }) => set.classification === "unclassified",
                    ).length
                  }{" "}
                  unclassified sets
                </p>
                {unmapped.length > 0 && (
                  <details>
                    <summary>
                      Unclassified exercises · {unmapped.length} sets
                    </summary>
                    <ul className="strength-set-links">
                      {unmapped.map(({ workout, set }) => (
                        <li key={`${workout.id}:${set.id}`}>
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => onOpen(workout.id, set.id)}
                          >
                            {set.label} · {workout.name} ·{" "}
                            {dateLabel(workout.date)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>
            );
          })}
        </div>
        {region && (
          <aside
            className="strength-region-detail"
            aria-label={`${regions[region]} breakdown`}
            aria-live="polite"
          >
            <h4>{regions[region]}</h4>
            {periods.map((period, index) => {
              const matches = period.entries.filter(
                ({ set }) =>
                  set.mapping.primary.includes(region) ||
                  set.mapping.secondary.includes(region),
              );
              const primary = matches.filter(({ set }) =>
                set.mapping.primary.includes(region),
              ).length;
              const chosen = matches.filter(({ set }) =>
                set.mapping[role].includes(region),
              );
              const weeks = weeklySeries(
                chosen.map(({ workout }) => workout.date),
                period.start,
                period.end,
              );
              const highest = Math.max(1, ...weeks.map(({ count }) => count));
              return (
                <section key={index}>
                  {periods.length > 1 && <h5>{period.title}</h5>}
                  <p>
                    {primary} primary · {matches.length - primary} secondary
                    sets
                  </p>
                  {period.days > 1 && (
                    <details open={weeks.length < 10}>
                      <summary>Weekly {role} sets</summary>
                      <ul className="strength-weekly">
                        {weeks.map(({ week, count }) => (
                          <li key={week}>
                            <span>{dateLabel(week, true)}</span>
                            <meter
                              min={0}
                              max={highest}
                              value={count}
                              aria-label={`Week of ${dateLabel(week, true)}`}
                            />
                            <strong>{count}</strong>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {matches.length ? (
                    <ul className="strength-set-links">
                      {matches.map(({ workout, set }) => (
                        <li key={`${workout.id}:${set.id}`}>
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => onOpen(workout.id, set.id)}
                          >
                            {set.label} · {workout.name} ·{" "}
                            {dateLabel(workout.date)}
                          </button>
                          <span className="hint">
                            {set.mapping.primary.includes(region)
                              ? "Primary"
                              : "Secondary"}
                          </span>
                          {onExercise && set.exercise && (
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => onExercise(set.exercise!)}
                            >
                              View progression
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="hint">No included sets for this region.</p>
                  )}
                </section>
              );
            })}
          </aside>
        )}
      </div>
    </section>
  );
}
