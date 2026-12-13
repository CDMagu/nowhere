export const FIRST_END_DATE = "1970-01-01";

const daySteps: Record<string, number> = {
  daily: 1,
  "7": 7,
  biweekly: 14,
  "28": 28,
  "90": 90,
};
const monthSteps: Record<string, number> = {
  monthly: 1,
  six_months: 6,
  year: 12,
};

export type PeriodEnd = { end: string; preferredDay?: number };

export function stepPeriod(
  period: PeriodEnd,
  preset: string,
  today: string,
  direction: -1 | 1,
): PeriodEnd {
  if (preset === "all") return period;
  const date = new Date(`${period.end || today}T00:00:00Z`);
  const months = monthSteps[preset];
  const preferredDay = months
    ? (period.preferredDay ?? date.getUTCDate())
    : undefined;
  if (preferredDay !== undefined) {
    date.setUTCMonth(date.getUTCMonth() + months * direction, 1);
    const lastDay = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
    ).getUTCDate();
    date.setUTCDate(Math.min(preferredDay, lastDay));
  } else {
    date.setUTCDate(date.getUTCDate() + daySteps[preset] * direction);
  }
  const end = date.toISOString().slice(0, 10);
  if (end >= today) return { end: "" };
  return { end: end < FIRST_END_DATE ? FIRST_END_DATE : end, preferredDay };
}
