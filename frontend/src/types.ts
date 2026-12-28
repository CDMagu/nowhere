export type Source = "demo" | "live";
export type Tab =
  | "overview"
  | "running"
  | "races"
  | "football"
  | "strength"
  | "recovery"
  | "activities"
  | "analysis"
  | "settings";
export interface Profile {
  first_name: string;
  height_cm: number | null;
  weight_kg: number | null;
  age: number | null;
  garmin_model: string;
  units: "metric" | "imperial";
  weight_unit?: "kg" | "lb" | "st" | null;
  height_unit?: "cm" | "in" | null;
  elevation_unit?: "m" | "ft" | null;
  speed_unit?: "km/h" | "mph" | "m/s" | null;
  timezone: string;
  weekly_goal_km: number;
}
export interface Activity {
  id: string;
  name: string;
  type: string;
  sport: string;
  start_time: string;
  favourite?: boolean;
  distance_meters?: number;
  duration_seconds?: number;
  pace_seconds_km?: number | null;
  avg_hr_bpm?: number;
  max_hr_bpm?: number;
  calories?: number;
  elevation_gain_meters?: number;
  avg_cadence?: number;
  avg_power_watts?: number;
  training_effect?: number;
  anaerobic_training_effect?: number;
  training_load?: number;
  max_speed_mps?: number;
  [key: string]: unknown;
}
export interface Summary {
  sessions: number;
  distance_meters: number | null;
  duration_seconds: number | null;
  pace_seconds_km: number | null;
  avg_hr_bpm: number | null;
  calories: number | null;
  elevation_gain_meters: number | null;
  training_load: number | null;
  avg_cadence: number | null;
  avg_power_watts: number | null;
  max_speed_mps: number | null;
}
export interface Health {
  date: string;
  sleep_seconds?: number;
  sleep_score?: number;
  resting_heart_rate_bpm?: number;
  avg_overnight_hrv?: number;
  readiness_score?: number;
  body_battery_current?: number;
  avg_stress_level?: number;
  weight_kg?: number;
  total_steps?: number;
  [key: string]: unknown;
}
export interface Capability {
  key: string;
  label: string;
  unit: string;
  state: string;
  count: number;
}
export interface Device {
  device_name?: string;
  model?: string;
  is_primary?: boolean;
  last_sync_time?: string;
  [key: string]: unknown;
}
export interface Dashboard {
  timeframe: string;
  source: Source;
  start: string;
  end: string;
  summary: Summary;
  previous: Summary;
  delta: Record<string, number | null>;
  activities: Activity[];
  series: {
    date: string;
    running: number;
    football: number;
    other: number;
    sessions: number;
  }[];
  health: Health[];
  capabilities: Capability[];
  fastest_sessions: Activity[];
  running: Summary;
  football: Summary;
  devices: Device[];
  extras: { name: string; payload: unknown }[];
  metric_statuses: Record<
    string,
    { state: string; message: string; checked_at: string }
  >;
  week_distance_km: number;
  week_distance_date: string;
}
export interface SyncPreferences {
  startup_enabled: boolean;
  startup_days: 7 | 30 | 90;
  include_health: boolean;
}
export interface Status {
  sync: {
    running: boolean;
    phase: string;
    imported: number;
    completed: number;
    total: number;
    warnings: string[];
    error: string | null;
  };
  last_sync: string | null;
  sync_preferences: SyncPreferences;
  full_history_complete: boolean;
  profile: Profile;
  live_count: number;
  today: string;
  mcp_transport: string;
  garmin_busy?: boolean;
  credentials?: {
    available: boolean;
    disabled: boolean;
    cleanup_required: boolean;
    retained_legacy_copy: boolean;
    remote: boolean;
    error: string | null;
  };
}
export interface Detail {
  activity: Activity;
  laps?: Record<string, unknown>[];
  zones?: unknown;
}
