import { createContext, useContext } from "react";
import type { Profile } from "./types";

export const KG_TO_LB = 2.2046226218487757;
export const METRES_TO_FEET = 3.280839895013123;
export const presets = {
  metric: {
    units: "metric",
    weight_unit: "kg",
    height_unit: "cm",
    elevation_unit: "m",
    speed_unit: "km/h",
  },
  imperial: {
    units: "imperial",
    weight_unit: "lb",
    height_unit: "in",
    elevation_unit: "ft",
    speed_unit: "mph",
  },
  uk: {
    units: "imperial",
    weight_unit: "st",
    height_unit: "cm",
    elevation_unit: "m",
    speed_unit: "mph",
  },
} as const;
export function measurements(profile?: Partial<Profile>) {
  const fallback =
    profile?.units === "imperial" ? presets.imperial : presets.metric;
  return {
    units: profile?.units ?? fallback.units,
    weight_unit: profile?.weight_unit ?? fallback.weight_unit,
    height_unit: profile?.height_unit ?? fallback.height_unit,
    elevation_unit: profile?.elevation_unit ?? fallback.elevation_unit,
    speed_unit: profile?.speed_unit ?? fallback.speed_unit,
  };
}
export type Measurements = ReturnType<typeof measurements>;
export const MeasurementContext = createContext<Measurements>(measurements());
export const useMeasurements = () => useContext(MeasurementContext);
export function weightFactor(unit: Measurements["weight_unit"]) {
  return unit === "kg" ? 1 : unit === "lb" ? KG_TO_LB : KG_TO_LB / 14;
}
export function heightFactor(unit: Measurements["height_unit"]) {
  return unit === "cm" ? 1 : 1 / 2.54;
}
export function convertedMeasurement(
  key: string,
  value: number,
  prefs: Measurements,
) {
  if (key === "weight_kg") return value * weightFactor(prefs.weight_unit);
  if (key === "height_cm") return value * heightFactor(prefs.height_unit);
  if (key === "elevation_gain_meters" || key === "elevation_loss_meters")
    return value * (prefs.elevation_unit === "ft" ? METRES_TO_FEET : 1);
  if (key === "max_speed_mps" || key === "avg_speed_mps")
    return (
      value *
      (prefs.speed_unit === "mph"
        ? 2.2369362920544
        : prefs.speed_unit === "km/h"
          ? 3.6
          : 1)
    );
  return value;
}
export function measurementUnit(
  key: string,
  fallback: string,
  prefs: Measurements,
) {
  if (key === "weight_kg") return prefs.weight_unit;
  if (key === "height_cm") return prefs.height_unit;
  if (key === "elevation_gain_meters" || key === "elevation_loss_meters")
    return prefs.elevation_unit;
  if (key === "max_speed_mps" || key === "avg_speed_mps")
    return prefs.speed_unit;
  return fallback;
}
