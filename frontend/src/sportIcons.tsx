import { Activity, createLucideIcon, Dumbbell, Footprints } from "lucide-react";

export const SoccerBall = createLucideIcon("SoccerBall", [
  ["circle", { cx: "12", cy: "12", r: "9", key: "outline" }],
  [
    "path",
    {
      d: "m12 8 4 3-1.5 4.5h-5L8 11l4-3Z",
      fill: "currentColor",
      key: "centre",
    },
  ],
  [
    "path",
    {
      d: "M12 8V3m4 8 4.5-1.5m-6 6 2.8 3.8m-7.8-3.8-2.8 3.8M8 11 3.5 9.5",
      key: "seams",
    },
  ],
]);

export function iconForSport(sport: string) {
  switch (sport) {
    case "running":
      return Footprints;
    case "football":
      return SoccerBall;
    case "strength":
      return Dumbbell;
    default:
      return Activity;
  }
}

export function ActivitySportIcon({
  sport,
  recordedType,
}: {
  sport: string;
  recordedType: string;
}) {
  const Icon = iconForSport(sport);
  const locallyClassifiedFootball =
    sport === "football" &&
    !["soccer", "football", "soccer_football"].includes(
      recordedType.toLowerCase(),
    );
  return (
    <>
      <Icon size={17} aria-hidden="true" />
      {locallyClassifiedFootball && <span className="sr-only">Football</span>}
    </>
  );
}
