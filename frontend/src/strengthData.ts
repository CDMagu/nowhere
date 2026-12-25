import { fmt } from "./utils";

export type Classification = "working" | "warmup" | "unclassified";
export type LoadKind = "unknown" | "bodyweight" | "added" | "assistance";
export type LoadBasis = "unspecified" | "total" | "per_hand";
export type Role = "primary" | "secondary";

export interface SetValues {
  exercise: string | null;
  custom_name: string;
  reps: number | null;
  seconds: number | null;
  load: number | null;
  unit: "kg" | "lb";
  load_kind: LoadKind;
  load_basis: LoadBasis;
  classification: Classification;
  tags: string[];
  excluded: boolean;
}

export interface Mapping {
  primary: string[];
  secondary: string[];
  source: "user" | "garmin" | "library" | "unclassified";
  reference: string | null;
}

export interface StrengthSet extends SetValues {
  id: string;
  revision: string;
  label: string;
  mapping: Mapping;
  origin: "garmin" | "local";
  edited: boolean;
  recorded: SetValues | null;
  recorded_weight_grams: number | null;
  conflict: "unmatched" | "overlap" | null;
}

export interface Workout {
  id: string;
  name: string;
  date: string;
  status: "pending" | "imported" | "empty" | "failed";
  message: string | null;
  sets: StrengthSet[];
}

export interface StrengthData {
  workouts: Workout[];
  regions: Record<string, string>;
  catalogue_count: number;
  library_count: number;
}

export interface Filters {
  classes: Classification[];
  tags: string[];
}

export type SetEntry = { workout: Workout; set: StrengthSet };

export const classes: Record<Classification, string> = {
  working: "Working",
  warmup: "Warm-up",
  unclassified: "Unclassified",
};

export const loadKinds: Record<LoadKind, string> = {
  unknown: "Unknown",
  bodyweight: "Bodyweight",
  added: "External load",
  assistance: "Assistance",
};

export const loadBases: Record<LoadBasis, string> = {
  unspecified: "Unspecified",
  total: "Total load",
  per_hand: "Per hand",
};

export const defaultFilters: Filters = {
  classes: ["working", "unclassified"],
  tags: [],
};

export const statusLabels: Record<Workout["status"], string> = {
  pending: "Sets not yet fetched",
  imported: "Garmin sets imported",
  empty: "Garmin returned no sets",
  failed: "Could not load Garmin sets",
};

export function includedSets(
  workouts: Workout[],
  filters: Filters,
): SetEntry[] {
  return workouts.flatMap((workout) =>
    workout.sets
      .filter(
        (set) =>
          !set.excluded &&
          !set.conflict &&
          filters.classes.includes(set.classification) &&
          (!filters.tags.length ||
            set.tags.some((tag) => filters.tags.includes(tag)) ||
            (!set.tags.length && filters.tags.includes(""))),
      )
      .map((set) => ({ workout, set })),
  );
}

export function countRegions(entries: SetEntry[], role: Role) {
  const counts: Record<string, number> = {};
  for (const { set } of entries) {
    for (const region of set.mapping[role]) {
      counts[region] = (counts[region] ?? 0) + 1;
    }
  }
  return counts;
}

export function daysInPeriod(start: string, end: string) {
  return Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
}

export function shiftDate(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}

export function calendarWeek(date: string) {
  const weekday = new Date(date).getUTCDay();
  return shiftDate(date, -((weekday + 6) % 7));
}

export function weeklySeries(dates: string[], start: string, end: string) {
  const counts = new Map<string, number>();
  for (const date of dates) {
    const week = calendarWeek(date);
    counts.set(week, (counts.get(week) ?? 0) + 1);
  }
  const series: { week: string; count: number }[] = [];
  const finalWeek = calendarWeek(end);
  for (
    let week = calendarWeek(start);
    week <= finalWeek;
    week = shiftDate(week, 7)
  ) {
    series.push({ week, count: counts.get(week) ?? 0 });
  }
  return series;
}

export function kg(set: SetValues) {
  return set.load === null
    ? null
    : set.load * (set.unit === "lb" ? 0.45359237 : 1);
}

export const workoutURL = (id: string) =>
  `/strength/workouts/${encodeURIComponent(id)}`;

export function setText(set: SetValues) {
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
