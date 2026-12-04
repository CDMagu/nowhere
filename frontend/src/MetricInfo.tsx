import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

const descriptions: Record<string, string> = {
  "Race predictions":
    "Garmin’s estimated finish times for standard race distances. Each point is a saved observation, not a guaranteed result. Dates come from Garmin when available, otherwise from the sync date. Missing historical predictions are not reconstructed.",
  "Official race results":
    "Fastest logged chip or gun finish for each standard distance across your complete local race log. Chip time measures start-line to finish-line time; gun time starts at the event’s start signal. Self-timed results are kept in the log but excluded from official personal bests.",
  avg_overnight_hrv:
    "HRV is the variation in time between heartbeats, measured in milliseconds. Charts show Garmin’s nightly average during sleep; period cards average the recorded nights. Compare trends with your own baseline rather than other people’s numbers.",
  resting_heart_rate_bpm:
    "Your recorded resting heart rate in beats per minute. The chart shows daily records; trends give more context than a single reading.",
  sleep_seconds:
    "Recorded time asleep, displayed in hours. Missing nights are left blank rather than treated as zero sleep.",
  sleep_score:
    "Garmin’s sleep score, from 0 to 100. Higher scores indicate better estimated sleep quality; this is different from sleep duration.",
  training_load:
    "Garmin’s recorded estimate of training strain. Totals add recorded session loads over the selected period; missing loads are excluded.",
  training_effect:
    "Garmin’s estimate of an activity’s aerobic training impact, on a 0–5 scale. It describes training stimulus rather than a performance grade.",
  anaerobic_effect:
    "Garmin’s estimate of high-intensity training impact, on a 0–5 scale, when recorded by your device.",
  avg_hr_bpm:
    "Average recorded heart rate during exercise. Overview averages are weighted by session duration; analysis averages give each measured session equal weight.",
  max_hr_bpm:
    "Highest recorded heart rate in the selected session or period, in beats per minute. This is not an estimate of your physiological maximum.",
  pace_seconds_km:
    "Time taken per kilometre or mile. A smaller value means a faster pace. Whole-session pace uses recorded duration and distance, including any recorded pauses.",
  avg_cadence:
    "Recorded cadence: steps per minute during running. Values are shown as Garmin returns them, without guessing whether to double them.",
  elevation_gain_meters:
    "Total recorded uphill elevation, in metres or feet. This is accumulated climbing, not the difference between starting and finishing altitude.",
  weight_kg:
    "Recorded weigh-ins over time, converted to your preferred units. Your manually entered profile weight does not replace historical weigh-ins.",
  distance_meters:
    "Recorded distance over the selected period, displayed in kilometres or miles. Totals include the sports and sessions selected for this view.",
  duration_seconds:
    "Recorded activity duration. This may include pauses, depending on how Garmin recorded the session.",
  max_speed_mps:
    "Highest recorded speed, converted to your chosen speed unit. It does not indicate the number of sprints or time spent sprinting.",
  calories:
    "Garmin’s recorded energy estimate in kilocalories. Period totals add available activity estimates.",
  readiness_score:
    "Garmin’s training readiness score, from 1 to 100, when available. It combines recovery signals and is an estimate rather than a guarantee of performance.",
  body_battery:
    "Garmin’s estimated energy reserve, on a 0–100 scale. It reflects recorded stress, recovery and activity signals.",
  "Cumulative distance":
    "A running total of selected activity distances. Each point adds that day’s distance to the days before it, so the final point is the selected period’s total.",
  "Your training calendar":
    "Daily distance for your selected sports and sessions. Darker or stronger cells mean more distance; at most the latest 366 selected days are shown.",
  "Pace and heart rate":
    "Each point represents a measured running session. Compare average pace and heart rate to explore patterns; different terrain, weather and workouts can affect both.",
  "When you train":
    "Your selected activities grouped by weekday. This helps show habitual training days, not which day produces better performance.",
};
const aliases: Record<string, string> = {
  "Overnight HRV": "avg_overnight_hrv",
  "Average heart rate": "avg_hr_bpm",
  "Average pace": "pace_seconds_km",
  "Total distance": "distance_meters",
  "Elevation climbed": "elevation_gain_meters",
  "Maximum speed": "max_speed_mps",
  "Training load": "training_load",
  "Average cadence": "avg_cadence",
  "Sleep score": "sleep_score",
  "Average sleep": "sleep_seconds",
  "Resting heart rate": "resting_heart_rate_bpm",
  "Energy used": "calories",
  "Time in motion": "duration_seconds",
};

export function MetricInfo({ metric }: { metric: string }) {
  const id = useId();
  const [position, setPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const portalHost = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!position) return;
    const dismiss = () => setPosition(null);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [position]);
  const text = descriptions[aliases[metric] ?? metric];
  if (!text) return null;
  const show = (element: HTMLButtonElement) => {
    portalHost.current = element.closest("dialog");
    const rect = element.getBoundingClientRect();
    const width = Math.min(264, window.innerWidth - 24);
    setPosition({
      left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)),
      top:
        rect.bottom + 8 < window.innerHeight - 160
          ? rect.bottom + 8
          : Math.max(12, rect.top - 160),
    });
  };
  return (
    <>
      <button
        type="button"
        className="metric-info"
        aria-label={`About ${metric.replaceAll("_", " ")}`}
        aria-describedby={position ? id : undefined}
        onMouseEnter={(e) => show(e.currentTarget)}
        onMouseLeave={() => setPosition(null)}
        onFocus={(e) => show(e.currentTarget)}
        onBlur={() => setPosition(null)}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          show(e.currentTarget);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            setPosition(null);
          }
        }}
      >
        i
      </button>
      {position &&
        createPortal(
          <span
            id={id}
            role="tooltip"
            className="metric-tooltip"
            style={position}
          >
            {text}
          </span>,
          portalHost.current ?? document.body,
        )}
    </>
  );
}
