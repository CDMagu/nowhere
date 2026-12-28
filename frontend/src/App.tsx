import Races, { type RacePlanEditor } from "./Races";
import {
  MeasurementContext,
  measurements,
  convertedMeasurement,
} from "./measurements";
import { useReducedMotion } from "./motion";
import { FIRST_END_DATE, stepPeriod, type PeriodEnd } from "./periodNavigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Dumbbell,
  Footprints,
  Heart,
  LayoutDashboard,
  List,
  RefreshCw,
  Settings as SettingsIcon,
  TrendingUp,
  Watch,
  Zap,
} from "lucide-react";
import type { Activity, Dashboard, Source, Status, Tab } from "./types";
import {
  api,
  average,
  dateLabel,
  distance,
  duration,
  fmt,
  pace,
  present,
} from "./utils";
import {
  ActivityDetail,
  ActivityTable,
  emptyActivityRanges,
  Comparison,
  Empty,
  JsonMetrics,
  Recovery,
  Performance,
  RunTrends,
  Stat,
  TrainingChart,
} from "./components";
import Settings from "./Settings";
import Analysis from "./Analysis";
import Strength from "./Strength";
import { defaultFilters } from "./strengthData";
import ThemeControl from "./ThemeControl";
import { SoccerBall as ActivityIcon } from "./sportIcons";

const tabs: { id: Tab; label: string; icon: typeof ActivityIcon }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "running", label: "Running", icon: Footprints },
  { id: "races", label: "Race centre", icon: TrendingUp },
  { id: "football", label: "Football", icon: ActivityIcon },
  { id: "strength", label: "Strength", icon: Dumbbell },
  { id: "recovery", label: "Health & recovery", icon: Heart },
  { id: "activities", label: "Activities", icon: List },
  { id: "analysis", label: "Analysis", icon: TrendingUp },
  { id: "settings", label: "Settings", icon: SettingsIcon },
];
const titles: Record<Tab, [string, string]> = {
  overview: [
    "Your effort. In perspective.",
    "A clearer view of your training, one day at a time.",
  ],
  running: [
    "Find your running rhythm.",
    "From easy miles to big efforts. See how it all adds up.",
  ],
  races: [
    "Your next finish line.",
    "Follow race predictions, set goals and record your official results.",
  ],
  football: [
    "From the road to the pitch.",
    "A complementary view of your football training.",
  ],
  strength: [
    "Strength training",
    "Review your workouts, lift progression and muscle groups.",
  ],
  recovery: [
    "The other half of training.",
    "Sleep, recovery and health, alongside your effort.",
  ],
  activities: [
    "A record of showing up.",
    "Explore your sessions and compare the details.",
  ],
  analysis: [
    "Your training, explored.",
    "Choose the data that matters. Discover patterns across your training and recovery.",
  ],
  settings: [
    "Make nowhere yours.",
    "Your profile, Garmin connection and data preferences.",
  ],
};
export default function App() {
  const [tab, setTab] = useState<Tab>("overview");
  const [source, setSourceState] = useState<Source>(() =>
    (localStorage.getItem("nowhere-source") ||
      localStorage.getItem("stride-source")) === "live"
      ? "live"
      : "demo",
  );
  const [days, setDays] = useState("28");
  const [activityRanges, setActivityRanges] = useState(emptyActivityRanges);
  const [racePlanVersion, setRacePlanVersion] = useState(0);
  const [racePlanEditor, setRacePlanEditor] = useState<RacePlanEditor>({
    draft: null,
    saving: false,
    error: "",
    message: "",
  });
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [{ end }, setPeriodEnd] = useState<PeriodEnd>({ end: "" });
  const [dashboard, setDashboard] = useState<{
    query: string;
    data: Dashboard;
  } | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<string | null>(null);
  const [strengthFilters, setStrengthFilters] = useState(defaultFilters);
  const [strengthExercise, setStrengthExercise] = useState("");
  const [strengthVersion, setStrengthVersion] = useState(0);
  const [focusStrengthProgression, setFocusStrengthProgression] =
    useState(false);
  const [focusedStrengthSet, setFocusedStrengthSet] = useState<string>();
  const [comparison, setComparison] = useState<Activity[] | null>(null);
  const [version, setVersion] = useState(0);
  const [toast, setToast] = useState("");
  const contentRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const sport =
    tab === "running" ? "running" : tab === "football" ? "football" : "all";
  const timeframe = /^\d+$/.test(days) ? `days=${days}` : `timeframe=${days}`;
  const today = status?.today;
  const endDate = end || today || "";
  const dashboardQuery = `/dashboard?source=${source}&${timeframe}&sport=${sport}${end ? `&end=${end}` : ""}`;
  const data = dashboard?.query === dashboardQuery ? dashboard.data : null;
  const syncRefresh =
    source === "live" && status
      ? [
          status.last_sync,
          status.sync.running,
          status.sync.phase,
          status.sync.imported,
          status.sync.completed,
        ].join("|")
      : "";
  const hasData = Boolean(data);
  useEffect(() => {
    if (reducedMotion || !contentRef.current) return;
    // Animate existing elements rather than remounting forms or analysis state.
    const elements = Array.from(
      contentRef.current.querySelectorAll<HTMLElement>(
        ".page-heading, .stat, .card, .goal-card, .recovery-strip",
      ),
    ).filter((element) => !element.parentElement?.closest(".card"));
    const animations = elements.slice(0, 14).map((element, index) =>
      element.animate(
        [
          { opacity: 0.65, transform: "translateY(8px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        {
          duration: 360,
          delay: Math.min(index * 24, 144),
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "backwards",
        },
      ),
    );
    return () => animations.forEach((animation) => animation.cancel());
  }, [tab, hasData, reducedMotion]);
  const refreshStatus = useCallback(async () => {
    const next = await api<Status>("/status");
    setStatus(next);
    setPeriodEnd((period) => (period.end >= next.today ? { end: "" } : period));
  }, []);
  useEffect(() => {
    refreshStatus().catch((e) => {
      setError(e.message);
      setLoading(false);
    });
    const timer = setInterval(() => refreshStatus().catch(() => {}), 3000);
    return () => clearInterval(timer);
  }, [refreshStatus]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError("");
    api<Dashboard>(dashboardQuery, { signal: ctrl.signal })
      .then((d) => {
        if (ctrl.signal.aborted) return;
        setDashboard({ query: dashboardQuery, data: d });
        setLoading(false);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => ctrl.abort();
  }, [dashboardQuery, today, syncRefresh, version]);
  function navigatePeriod(direction: -1 | 1) {
    if (today)
      setPeriodEnd((period) => stepPeriod(period, days, today, direction));
  }
  function closeDetail() {
    setFocusedStrengthSet(undefined);
    setDetail(null);
  }
  function openStrengthWorkout(id: string, setId?: string) {
    setFocusedStrengthSet(setId);
    setDetail(id);
  }
  function openStrengthExercise(exercise: string) {
    setStrengthExercise(exercise);
    closeDetail();
    setTab("strength");
    setFocusStrengthProgression(true);
  }
  function setSource(s: Source) {
    setSourceState(s);
    localStorage.setItem("nowhere-source", s);
    closeDetail();
    setStrengthFilters(defaultFilters);
    setStrengthExercise("");
    setFocusStrengthProgression(false);
    setComparison(null);
  }
  async function updateFavourite(id: string, favourite: boolean) {
    await api(
      `/activities/${encodeURIComponent(id)}/favourite?source=${source}`,
      {
        method: "PUT",
        body: JSON.stringify({ favourite }),
      },
    );
    setDashboard((current) => {
      if (!current || current.data.source !== source) return current;
      const activities = current.data.activities.map((activity) =>
        activity.id === id ? { ...activity, favourite } : activity,
      );
      return { ...current, data: { ...current.data, activities } };
    });
    setVersion((v) => v + 1);
  }
  async function startSync(
    start?: string,
    finish?: string,
    health = status?.sync_preferences.include_health ?? true,
    importAll?: boolean,
  ) {
    await api("/sync", {
      method: "POST",
      body: JSON.stringify({
        start_date: start || null,
        end_date: finish || null,
        include_health: health,
        import_all: importAll ?? null,
      }),
    });
    setSource("live");
    if (importAll) showAllTime();
    await refreshStatus();
    setToast("Garmin sync started. Pages update as data comes in.");
  }
  function showAllTime() {
    setDays("all");
    setPeriodEnd({ end: "" });
  }
  const measurementPrefs = measurements(status?.profile);
  const imperial = status?.profile.units === "imperial";
  useEffect(() => {
    setActivityRanges((ranges) => ({
      ...ranges,
      minDistance: "",
      maxDistance: "",
    }));
  }, [imperial]);
  const unit = imperial ? "mi" : "km";
  const name =
    status?.profile.first_name || (source === "demo" ? "Alex" : "athlete");
  const health = data?.health.at(-1);
  const goal = status?.profile.weekly_goal_km || 30;
  const goalIsCurrent = Boolean(today && data?.week_distance_date === today);
  const weekDistance = data?.week_distance_km ?? 0;
  const goalRemaining = Math.max(0, goal - weekDistance);
  const goalProgress = Math.min(100, (weekDistance / goal) * 100);
  // Allow for floating-point error in the total and the kilometres conversion.
  const goalReached = goalRemaining <= goal * Number.EPSILON * 4;
  const remainingDistance = distance(goalRemaining * 1000, imperial);
  const weekday = today ? new Date(`${today}T00:00:00Z`).getUTCDay() : null;
  const daysLeft = weekday === null ? null : (7 - weekday) % 7;
  const summary = data?.summary;
  const credentials = status?.credentials;
  const garminAvailable =
    credentials &&
    !credentials.disabled &&
    !credentials.cleanup_required &&
    (credentials.available || credentials.remote);
  const needsGarminSetup =
    status && !status.live_count && !status.last_sync && !garminAvailable;
  const limitedPeriod = days !== "all" || Boolean(end);
  const activityLabel =
    sport === "running"
      ? "runs"
      : sport === "football"
        ? "football sessions"
        : "activities";
  return (
    <MeasurementContext.Provider value={measurementPrefs}>
      <div className="app-shell">
        <aside className="sidebar">
          <a
            className="brand"
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setTab("overview");
            }}
            aria-label="nowhere overview"
          >
            <span className="brand-mark">
              <i />
              <i />
            </span>
            nowhere<span className="brand-period">.</span>
          </a>
          <div className="sidebar-caption">YOUR PERSONAL TRAINING SPACE</div>
          <nav aria-label="Main navigation">
            {tabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                className={`nav-item ${tab === id ? "active" : ""}`}
                onClick={() => {
                  setTab(id);
                  closeDetail();
                  setComparison(null);
                }}
                aria-current={tab === id ? "page" : undefined}
                aria-label={label}
              >
                <Icon size={19} />
                <span>{label}</span>
                {id === tab && <i />}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="local-note">
              <ShieldIcon />
              <div>
                <strong>Personal by design</strong>
                <span>Your data stays on this machine.</span>
              </div>
            </div>
            <button
              className="sidebar-profile"
              onClick={() => setTab("settings")}
            >
              <span className="avatar">{name.slice(0, 1).toUpperCase()}</span>
              <span>
                <strong>{name}</strong>
                <small>
                  {status?.profile.garmin_model || "Your Garmin journey"}
                </small>
              </span>
              <SettingsIcon size={16} />
            </button>
          </div>
        </aside>
        <main>
          <header className="topbar">
            <div className="breadcrumb">
              Your workspace <span>/</span>{" "}
              <strong>{tabs.find((t) => t.id === tab)?.label}</strong>
            </div>
            <div className="topbar-actions">
              <ThemeControl />
              <span className="local-pill">
                <span className="status-dot connected" />
                Local workspace
              </span>
              <button
                className="icon-button"
                aria-label="Setup and help"
                onClick={() => setTab("settings")}
              >
                <CircleHelp size={19} />
              </button>
              <button
                className="avatar small"
                onClick={() => setTab("settings")}
                aria-label="Edit profile"
              >
                {name.slice(0, 1).toUpperCase()}
              </button>
            </div>
          </header>
          <div className="page-content" ref={contentRef}>
            <div className="welcome-row">
              <span className="eyebrow">
                {tab === "overview"
                  ? `WELCOME BACK, ${name.toUpperCase()}`
                  : "YOUR GARMIN JOURNEY"}
              </span>
              <span className="today">
                <CalendarDays size={14} />
                {status
                  ? dateLabel(status.today, true)
                  : "Your training dashboard"}
              </span>
            </div>
            <div className="page-heading">
              <div>
                <h1>{titles[tab][0]}</h1>
                <p>{titles[tab][1]}</p>
              </div>
              <button
                className="button primary"
                onClick={() => {
                  if (source === "demo") {
                    setTab("settings");
                    setToast(
                      "Authenticate and check your Garmin connection to get started.",
                    );
                  } else if (status && !status.last_sync) {
                    setTab("settings");
                  } else startSync().catch((e) => setError(e.message));
                }}
                disabled={!!status?.sync.running}
              >
                <RefreshCw
                  size={16}
                  className={status?.sync.running ? "spin" : ""}
                />
                {status?.sync.running
                  ? "Syncing…"
                  : source === "demo"
                    ? "Connect Garmin"
                    : "Sync Garmin"}
              </button>
            </div>
            <div className="filter-row">
              <div className="segmented" aria-label="Data source">
                <button
                  className={source === "demo" ? "active" : ""}
                  onClick={() => setSource("demo")}
                >
                  Demo data
                </button>
                <button
                  className={source === "live" ? "active" : ""}
                  onClick={() => setSource("live")}
                >
                  My Garmin
                </button>
              </div>
              {tab !== "settings" && (
                <div className="date-filters">
                  <label className="range-select">
                    <CalendarDays size={15} />
                    <select
                      aria-label="Date range"
                      value={days}
                      onChange={(e) => {
                        setDays(e.target.value);
                        setPeriodEnd((period) => ({ end: period.end }));
                      }}
                    >
                      <option value="daily">Daily</option>
                      <option value="7">Last 7 days</option>
                      <option value="biweekly">Biweekly · 14 days</option>
                      <option value="monthly">Monthly</option>
                      <option value="28">Last 4 weeks</option>
                      <option value="90">Last 3 months</option>
                      <option value="six_months">Last 6 months</option>
                      <option value="year">Last year</option>
                      <option value="all">All time · imported history</option>
                    </select>
                    <ChevronDown size={14} />
                  </label>
                  <label className="end-date">
                    <span>Ending</span>
                    <input
                      aria-label="Period end date"
                      type="date"
                      value={endDate}
                      min={FIRST_END_DATE}
                      max={today}
                      onChange={(e) => {
                        if (!e.target.validity.valid) return;
                        const date = e.target.value;
                        setPeriodEnd({ end: date === today ? "" : date });
                      }}
                    />
                  </label>
                  <div
                    className="period-navigation"
                    role="group"
                    aria-label="Period navigation"
                  >
                    {days !== "all" && (
                      <>
                        <button
                          className="icon-button"
                          aria-label="Previous period"
                          disabled={!today || endDate <= FIRST_END_DATE}
                          onClick={() => navigatePeriod(-1)}
                        >
                          <ChevronLeft size={17} aria-hidden="true" />
                        </button>
                        <button
                          className="icon-button"
                          aria-label="Next period"
                          disabled={!today || endDate >= today}
                          onClick={() => navigatePeriod(1)}
                        >
                          <ChevronRight size={17} aria-hidden="true" />
                        </button>
                      </>
                    )}
                    <button
                      className="button secondary period-today"
                      disabled={!today || endDate >= today}
                      onClick={() => setPeriodEnd({ end: "" })}
                    >
                      Today
                    </button>
                  </div>
                  <span className="period-range" role="status">
                    {data &&
                      (data.start === data.end
                        ? dateLabel(data.end, true)
                        : `${dateLabel(data.start, true)} – ${dateLabel(data.end, true)}`)}
                  </span>
                </div>
              )}
            </div>
            {source === "demo" && (
              <div className="demo-banner">
                <span>
                  <span className="demo-tag">DEMO</span> A preview of what’s
                  possible. These are illustrative stats.
                </span>
                <button onClick={() => setTab("settings")}>
                  Make it yours
                  <ArrowRight size={14} />
                </button>
              </div>
            )}
            {status?.sync.running && (
              <div className="sync-banner" role="status">
                <RefreshCw size={17} className="spin" />
                <div>
                  <strong>{status.sync.phase}</strong>
                  <span>
                    {status.sync.imported} activity records imported
                    {status.sync.total > 0
                      ? ` · ${status.sync.completed} / ${status.sync.total} processed`
                      : ""}
                  </span>
                </div>
              </div>
            )}
            {error && (
              <div className="alert" role="alert">
                {error}
                <button
                  className="button secondary"
                  onClick={() => {
                    refreshStatus().catch(() => {});
                    setVersion((v) => v + 1);
                  }}
                >
                  Retry
                </button>
              </div>
            )}
            {loading && !data && (
              <div className="loading-line" role="status">
                Loading your training data…
              </div>
            )}
            {status?.sync.error && tab !== "settings" && source === "live" && (
              <div className="alert">
                {status.sync.error}
                <button
                  className="text-button"
                  onClick={() => setTab("settings")}
                >
                  Connection settings
                  <ArrowRight size={14} />
                </button>
              </div>
            )}
            {tab === "settings" && status ? (
              <Settings
                status={status}
                data={data}
                source={source}
                onProfile={async () => {
                  await refreshStatus();
                  setVersion((v) => v + 1);
                }}
                onSync={startSync}
                onSource={setSource}
              />
            ) : (
              data && (
                <>
                  {source === "live" &&
                    data.activities.length === 0 &&
                    status &&
                    !status.sync.running &&
                    tab !== "recovery" &&
                    tab !== "races" &&
                    tab !== "strength" && (
                      <section className="card">
                        <Empty
                          title={
                            needsGarminSetup
                              ? "Your next chapter starts here"
                              : `No ${activityLabel} ${limitedPeriod ? "in this period" : "in your imported history"}`
                          }
                          text={
                            needsGarminSetup
                              ? "Connect Garmin and import your history to see your activities."
                              : limitedPeriod
                                ? "Try a wider date range to see earlier activities."
                                : "Activities appear here when Garmin returns them during a sync."
                          }
                          action={
                            needsGarminSetup ? (
                              <button
                                className="button primary"
                                onClick={() => setTab("settings")}
                              >
                                Set up Garmin
                                <ArrowRight size={15} />
                              </button>
                            ) : limitedPeriod ? (
                              <button
                                className="button secondary"
                                onClick={showAllTime}
                              >
                                Show all time
                              </button>
                            ) : undefined
                          }
                        />
                      </section>
                    )}
                  {(tab === "overview" ||
                    tab === "running" ||
                    tab === "football") &&
                    summary && (
                      <>
                        <div className="stats-grid">
                          <Stat
                            name={
                              tab === "football"
                                ? "Distance covered"
                                : "Total distance"
                            }
                            value={distance(summary.distance_meters, imperial)}
                            unit={unit}
                            delta={data.delta.distance_meters}
                            foot="No measured distance in this period"
                          />
                          <Stat
                            name="Time in motion"
                            value={duration(summary.duration_seconds)}
                            delta={data.delta.duration_seconds}
                          />
                          {tab === "football" ? (
                            <Stat
                              name="Average heart rate"
                              value={fmt(summary.avg_hr_bpm)}
                              unit="bpm"
                              foot="Weighted by session duration"
                            />
                          ) : (
                            <Stat
                              name={
                                tab === "overview"
                                  ? "Running pace"
                                  : "Average pace"
                              }
                              value={pace(
                                tab === "overview"
                                  ? data.running.pace_seconds_km
                                  : summary.pace_seconds_km,
                                imperial,
                              )}
                              unit={`/${unit}`}
                              delta={
                                tab === "running"
                                  ? data.delta.pace_seconds_km
                                  : null
                              }
                              goodDown
                              foot="Total running time ÷ distance"
                            />
                          )}
                          <Stat
                            name={
                              tab === "football"
                                ? "Football sessions"
                                : "Sessions completed"
                            }
                            value={fmt(summary.sessions)}
                            delta={data.delta.sessions}
                          />
                        </div>
                        <div className="dashboard-grid">
                          <TrainingChart
                            data={data}
                            imperial={imperial}
                            football={tab === "football"}
                          />
                          <section className="goal-card">
                            <div className="eyebrow">
                              {tab === "football"
                                ? "YOUR FOOTBALL WEEK"
                                : "A LITTLE FURTHER, EVERY WEEK"}
                            </div>
                            <h2>
                              {tab === "football"
                                ? "Bring your whole game."
                                : "Keep your momentum."}
                            </h2>
                            <p>
                              {tab === "football"
                                ? "See your football effort alongside the miles. Every session is part of your training story."
                                : "Running distance from Monday to today."}
                            </p>
                            {tab === "football" ? (
                              <div className="football-art" aria-hidden="true">
                                <div className="pitch">
                                  <div />
                                  <span>⚽</span>
                                </div>
                              </div>
                            ) : goalIsCurrent ? (
                              <>
                                <div
                                  className="goal-circle"
                                  style={
                                    {
                                      "--progress": `${goalProgress * 3.6}deg`,
                                    } as React.CSSProperties
                                  }
                                >
                                  <div>
                                    <strong>
                                      {goalReached
                                        ? 100
                                        : Math.min(
                                            99,
                                            Math.round(goalProgress),
                                          )}
                                      <small>%</small>
                                    </strong>
                                    <span>of weekly goal</span>
                                  </div>
                                </div>
                                <div className="goal-distance">
                                  <strong>
                                    {distance(weekDistance * 1000, imperial)}
                                  </strong>
                                  <span>
                                    {" "}
                                    / {distance(goal * 1000, imperial)} {unit}
                                  </span>
                                </div>
                                <div className="goal-subtitle">
                                  {goalReached
                                    ? "Goal reached"
                                    : `${Number(remainingDistance) === 0 ? "Less than 0.1" : remainingDistance} ${unit} remaining`}
                                  {daysLeft !== null &&
                                    (daysLeft === 0
                                      ? " · Last day this week"
                                      : ` · ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left after today`)}
                                </div>
                              </>
                            ) : (
                              <p role="status">
                                {error
                                  ? "Weekly goal progress unavailable."
                                  : "Loading weekly goal progress…"}
                              </p>
                            )}
                            <button
                              onClick={() =>
                                setTab(
                                  tab === "football"
                                    ? "activities"
                                    : "settings",
                                )
                              }
                            >
                              {tab === "football"
                                ? "Explore your sessions"
                                : "Edit your goal"}
                              <ArrowRight size={15} />
                            </button>
                          </section>
                        </div>
                        {tab === "overview" && (
                          <section className="recovery-strip">
                            <div className="recovery-intro">
                              <span className="feature-icon">
                                <Heart size={20} />
                              </span>
                              <div>
                                <strong>Beyond the workout</strong>
                                <span>
                                  {health
                                    ? `Latest recorded day · ${dateLabel(health.date)}`
                                    : "Your health & recovery"}
                                </span>
                              </div>
                            </div>
                            <div>
                              <small>Sleep</small>
                              <strong>{duration(health?.sleep_seconds)}</strong>
                            </div>
                            <div>
                              <small>Resting HR</small>
                              <strong>
                                {fmt(health?.resting_heart_rate_bpm)}{" "}
                                <span>bpm</span>
                              </strong>
                            </div>
                            <div>
                              <small>Body Battery</small>
                              <strong>
                                {fmt(health?.body_battery_current)}{" "}
                                <span>/100</span>
                              </strong>
                            </div>
                            <button
                              className="icon-button"
                              aria-label="View health and recovery"
                              onClick={() => setTab("recovery")}
                            >
                              <ArrowRight size={18} />
                            </button>
                          </section>
                        )}
                        {tab === "running" && (
                          <>
                            <RunTrends data={data} imperial={imperial} />
                            <Performance data={data} />
                            <div className="stats-grid secondary-stats">
                              <Stat
                                name="Elevation climbed"
                                value={fmt(
                                  present(summary.elevation_gain_meters)
                                    ? convertedMeasurement(
                                        "elevation_gain_meters",
                                        summary.elevation_gain_meters,
                                        measurementPrefs,
                                      )
                                    : null,
                                )}
                                unit={measurementPrefs.elevation_unit}
                                foot="Recorded elevation gain"
                              />
                              <Stat
                                name="Average cadence"
                                value={fmt(summary.avg_cadence)}
                                foot="As returned by Garmin MCP"
                              />
                              <Stat
                                name="Average power"
                                value={fmt(summary.avg_power_watts)}
                                unit="W"
                                foot="Average across measured sessions"
                              />
                              <Stat
                                name="Training load"
                                value={fmt(summary.training_load)}
                                foot="Sum of recorded activity load"
                              />
                            </div>
                            <section className="card">
                              <div className="card-heading">
                                <div>
                                  <div className="eyebrow">
                                    YOUR RUNNING HIGHLIGHTS
                                  </div>
                                  <h2>Fastest sessions this period</h2>
                                  <p>
                                    Whole-session average pace · these are not
                                    segment personal records.
                                  </p>
                                </div>
                                <TrendingUp size={22} />
                              </div>
                              <div className="highlights">
                                {data.fastest_sessions.length ? (
                                  data.fastest_sessions.map((a, i) => (
                                    <button
                                      key={a.id}
                                      onClick={() => setDetail(a.id)}
                                    >
                                      <span className="rank">0{i + 1}</span>
                                      <div>
                                        <strong>{a.name}</strong>
                                        <small>
                                          {dateLabel(a.start_time)} ·{" "}
                                          {distance(
                                            a.distance_meters,
                                            imperial,
                                          )}{" "}
                                          {unit}
                                        </small>
                                      </div>
                                      <strong>
                                        {pace(a.pace_seconds_km, imperial)}
                                        <small> /{unit}</small>
                                      </strong>
                                      <ArrowRight size={15} />
                                    </button>
                                  ))
                                ) : (
                                  <p className="hint">
                                    Recorded runs with distance and time will
                                    appear here.
                                  </p>
                                )}
                              </div>
                            </section>
                            <section className="card">
                              <div className="card-heading">
                                <div>
                                  <div className="eyebrow">GO DEEPER</div>
                                  <h2>Running metrics available to you</h2>
                                  <p>
                                    Open an activity to explore these
                                    measurements.
                                  </p>
                                </div>
                                <Watch size={22} />
                              </div>
                              <div className="capability-chips">
                                {data.capabilities.map((c) => (
                                  <span
                                    key={c.key}
                                    className={
                                      c.state === "available" ? "observed" : ""
                                    }
                                  >
                                    {c.state === "available" ? (
                                      <Check size={13} />
                                    ) : (
                                      <span className="mini-dash">—</span>
                                    )}
                                    {c.label}
                                  </span>
                                ))}
                              </div>
                              <p className="hint">
                                Green metrics have been recorded in your
                                imported running history. Others have not yet
                                been observed.
                              </p>
                              <details className="raw-details">
                                <summary>
                                  Garmin training, thresholds & predictions
                                </summary>
                                {data.extras.length ? (
                                  <JsonMetrics value={data.extras} />
                                ) : (
                                  <p className="hint">
                                    No advanced measurements have been returned
                                    yet.
                                  </p>
                                )}
                              </details>
                            </section>
                          </>
                        )}
                        {tab === "football" && (
                          <>
                            <div className="stats-grid secondary-stats">
                              <Stat
                                name="Energy used"
                                value={fmt(summary.calories)}
                                unit="kcal"
                                foot="Sum of recorded activity calories"
                              />
                              <Stat
                                name="Maximum speed"
                                value={
                                  present(summary.max_speed_mps)
                                    ? fmt(
                                        convertedMeasurement(
                                          "max_speed_mps",
                                          summary.max_speed_mps,
                                          measurementPrefs,
                                        ),
                                        1,
                                      )
                                    : "—"
                                }
                                unit={measurementPrefs.speed_unit}
                                foot="Highest recorded speed; not a sprint count"
                              />
                              <Stat
                                name="Training load"
                                value={fmt(summary.training_load)}
                                foot="Sum of recorded activity load"
                              />
                              <Stat
                                name="Time per session"
                                value={duration(
                                  average(
                                    data.activities.map(
                                      (a) => a.duration_seconds,
                                    ),
                                  ),
                                )}
                                foot="Average recorded session duration"
                              />
                            </div>
                            <div className="football-note">
                              <Zap size={19} />
                              <div>
                                <strong>
                                  Football is part of your training story.
                                </strong>
                                <p>
                                  Sessions recorded as soccer or football appear
                                  here. For sessions recorded as cardio, open
                                  the activity and classify it as football
                                  locally. Match events and sprint counts are
                                  not inferred.
                                </p>
                              </div>
                            </div>
                          </>
                        )}
                        <ActivityTable
                          activities={data.activities}
                          source={source}
                          imperial={imperial}
                          onSelect={setDetail}
                          compact
                        />
                        {data.activities.length > 5 && (
                          <button
                            className="text-button view-all"
                            onClick={() => setTab("activities")}
                          >
                            Explore all activities
                            <ArrowRight size={15} />
                          </button>
                        )}
                      </>
                    )}
                  {tab === "races" && (
                    <Races
                      key={source}
                      source={source}
                      data={data}
                      imperial={!!imperial}
                      today={status?.today ?? data.end}
                      planVersion={racePlanVersion}
                      planEditor={racePlanEditor}
                      setPlanEditor={setRacePlanEditor}
                      onPlanChanged={() => setRacePlanVersion((v) => v + 1)}
                    />
                  )}
                  {tab === "strength" && (
                    <Strength
                      key={source}
                      source={source}
                      start={data.start}
                      end={data.end}
                      timeframe={data.timeframe}
                      version={`${version}:${strengthVersion}:${status?.last_sync ?? ""}`}
                      onOpen={openStrengthWorkout}
                      exercise={strengthExercise}
                      onExercise={setStrengthExercise}
                      onInspectExercise={openStrengthExercise}
                      focusProgression={focusStrengthProgression}
                      onProgressionFocused={() =>
                        setFocusStrengthProgression(false)
                      }
                      filters={strengthFilters}
                      onFilters={setStrengthFilters}
                      weightUnit={measurementPrefs.weight_unit}
                    />
                  )}
                  {tab === "analysis" && (
                    <Analysis key={source} data={data} imperial={!!imperial} />
                  )}
                  {tab === "recovery" && <Recovery data={data} />}
                  {tab === "activities" && (
                    <ActivityTable
                      activities={data.activities}
                      source={source}
                      imperial={imperial}
                      onSelect={setDetail}
                      onCompare={setComparison}
                      ranges={activityRanges}
                      onRangesChange={setActivityRanges}
                      onFavouriteChange={updateFavourite}
                      favouritesOnly={favouritesOnly}
                      onFavouritesOnlyChange={setFavouritesOnly}
                    />
                  )}
                </>
              )
            )}
            <footer>
              <span className="footer-brand">nowhere.</span>
              <span>Your Garmin, in perspective.</span>
              <span>
                {source === "demo"
                  ? "Illustrative demo data"
                  : status?.last_sync
                    ? `Last synced ${new Date(status.last_sync).toLocaleString("en-GB", { timeZone: status.profile.timezone, dateStyle: "medium", timeStyle: "short" })}`
                    : "Waiting for your first sync"}
              </span>
            </footer>
          </div>
        </main>
        {toast && (
          <div className="toast" role="status">
            <Check size={17} />
            {toast}
          </div>
        )}
        {detail && (
          <ActivityDetail
            key={`${source}-${detail}`}
            id={detail}
            source={source}
            imperial={imperial}
            onClose={closeDetail}
            onChanged={() => setVersion((v) => v + 1)}
            strengthFilters={strengthFilters}
            setStrengthFilters={setStrengthFilters}
            focusedStrengthSet={focusedStrengthSet}
            onStrengthExercise={openStrengthExercise}
            onStrengthChanged={() => setStrengthVersion((value) => value + 1)}
          />
        )}{" "}
        {comparison && (
          <Comparison
            items={comparison}
            imperial={imperial}
            onClose={() => setComparison(null)}
          />
        )}
      </div>
    </MeasurementContext.Provider>
  );
}
function ShieldIcon() {
  return (
    <svg
      width="20"
      height="22"
      viewBox="0 0 20 22"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M10 2 18 5v6c0 4-4 7-8 9-4-2-8-5-8-9V5l8-3Z"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path d="m6 10 3 3 5-5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}
