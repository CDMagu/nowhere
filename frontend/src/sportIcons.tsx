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

const sportIcons = new Map([
  [
    "running",
    { icon: Footprints, label: "Running", recorded: /\b(?:run|running)\b/i },
  ],
  [
    "football",
    {
      icon: SoccerBall,
      label: "Football",
      recorded: /\b(?:football|soccer)\b/i,
    },
  ],
  [
    "strength",
    {
      icon: Dumbbell,
      label: "Strength",
      recorded: /\b(?:strength|resistance)\b/i,
    },
  ],
]);

export function ActivitySportIcon({
  sport,
  recordedType,
}: {
  sport: string;
  recordedType: string;
}) {
  const presentation = sportIcons.get(sport);
  const Icon = presentation?.icon ?? Activity;
  const announceSport =
    presentation &&
    !presentation.recorded.test(recordedType.replaceAll("_", " "));
  return (
    <>
      <Icon size={17} aria-hidden="true" />
      {announceSport && <span className="sr-only">{presentation.label}</span>}
    </>
  );
}
