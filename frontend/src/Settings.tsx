import {
  measurements,
  presets,
  weightFactor,
  heightFactor,
} from "./measurements";
import { useEffect, useState } from "react";
import {
  Check,
  Download,
  Plug,
  RefreshCw,
  Save,
  Watch,
  ShieldCheck,
  Database,
  ArrowRight,
} from "lucide-react";
import type {
  Dashboard,
  Profile,
  Source,
  Status,
  SyncPreferences,
} from "./types";
import { api, dateLabel, fmt } from "./utils";

export default function Settings({
  status,
  data,
  source,
  onProfile,
  onSync,
  onSource,
}: {
  status: Status;
  data: Dashboard | null;
  source: Source;
  onProfile: () => Promise<void>;
  onSync: (
    start?: string,
    end?: string,
    health?: boolean,
    importAll?: boolean,
  ) => Promise<void>;
  onSource: (s: Source) => void;
}) {
  const [profile, setProfile] = useState<Profile>(status.profile);
  const [timezones, setTimezones] = useState<string[]>(["UTC"]);
  useEffect(() => {
    const controller = new AbortController();
    api<string[]>("/timezones", { signal: controller.signal })
      .then(setTimezones)
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const prefs = measurements(profile);
  const preset =
    Object.entries(presets).find(([, value]) =>
      Object.entries(value).every(
        ([key, unit]) => prefs[key as keyof typeof prefs] === unit,
      ),
    )?.[0] ?? "custom";
  const goalFactor = profile.units === "imperial" ? 1 / 1.609344 : 1;
  const display = (value: number | null, factor: number) =>
    value == null ? "" : Number((value * factor).toFixed(4));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [connected, setConnected] = useState(false);
  const [start, setStart] = useState(() => {
    const d = new Date(`${status.today}T12:00:00`);
    d.setDate(d.getDate() - 27);
    return d.toISOString().slice(0, 10);
  });
  const [end, setEnd] = useState(status.today);
  const [syncPrefs, setSyncPrefs] = useState<SyncPreferences>(
    status.sync_preferences,
  );
  const [savingSyncPrefs, setSavingSyncPrefs] = useState(false);
  const [syncPrefsMessage, setSyncPrefsMessage] = useState("");
  const [syncPrefsError, setSyncPrefsError] = useState("");
  const [setup, setSetup] = useState<"docker" | "native">("docker");
  useEffect(() => setProfile(status.profile), [JSON.stringify(status.profile)]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await api("/profile", { method: "PUT", body: JSON.stringify(profile) });
      await onProfile();
      setMessage("Your profile has been saved.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function saveSyncPreferences(e: React.FormEvent) {
    e.preventDefault();
    setSavingSyncPrefs(true);
    setSyncPrefsError("");
    setSyncPrefsMessage("");
    try {
      await api("/sync/preferences", {
        method: "PUT",
        body: JSON.stringify(syncPrefs),
      });
      setSyncPrefsMessage("Sync preferences saved.");
      await onProfile();
    } catch (e) {
      setSyncPrefsError((e as Error).message);
    } finally {
      setSavingSyncPrefs(false);
    }
  }
  async function syncFromSettings(allHistory: boolean) {
    setError("");
    try {
      await onSync(
        allHistory ? undefined : start,
        allHistory ? undefined : end,
        syncPrefs.include_health,
        allHistory,
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function check() {
    setChecking(true);
    setError("");
    setMessage("");
    try {
      await api("/connection", { method: "POST" });
      setConnected(true);
      setMessage("Connected to Garmin. You can now sync your history.");
      await onProfile();
    } catch (e) {
      setError((e as Error).message);
      setConnected(false);
    } finally {
      setChecking(false);
    }
  }
  const [disconnecting, setDisconnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const busy =
    checking || disconnecting || status.sync.running || status.garmin_busy;
  useEffect(() => {
    if (status.credentials?.disabled || status.credentials?.cleanup_required)
      setConnected(false);
  }, [status.credentials?.disabled, status.credentials?.cleanup_required]);
  async function changeConnection(action: "disconnect" | "enable-remote") {
    setDisconnecting(true);
    setError("");
    setMessage("");
    try {
      await api(`/garmin/${action}`, { method: "POST" });
      setConnected(false);
      setConfirmDisconnect(false);
      setMessage(
        action === "disconnect"
          ? "Garmin access disabled. Imported fitness data has been kept."
          : "Remote access enabled. Check the connection to verify it.",
      );
    } catch (e) {
      setConnected(false);
      setError((e as Error).message);
    } finally {
      await onProfile().catch(() => {});
      setDisconnecting(false);
    }
  }
  return (
    <div className="settings-layout">
      {error && (
        <div className="alert" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="notice" role="status">
          <Check size={17} />
          {message}
        </div>
      )}
      <section className="card">
        <div className="card-heading">
          <div>
            <div className="eyebrow">MAKE IT YOURS</div>
            <h2>Your athlete profile</h2>
            <p>Personal details stay in your local database.</p>
          </div>
          <span className="feature-icon">
            <ShieldCheck size={21} />
          </span>
        </div>
        <form onSubmit={save}>
          <div className="form-grid">
            <label>
              Measurement preset
              <select
                value={preset}
                onChange={(e) => {
                  const chosen =
                    presets[e.target.value as keyof typeof presets];
                  if (chosen) setProfile({ ...profile, ...chosen });
                }}
              >
                <option value="metric">Metric · kilometres, kilograms</option>
                <option value="imperial">Imperial · miles, pounds</option>
                <option value="uk">UK mixed · miles, stone</option>
                <option value="custom">Custom</option>
              </select>
            </label>
            <label>
              First name
              <input
                maxLength={60}
                placeholder="Your first name"
                value={profile.first_name}
                onChange={(e) =>
                  setProfile({ ...profile, first_name: e.target.value })
                }
              />
            </label>
            <label>
              Garmin model
              <input
                maxLength={120}
                placeholder="Enter your model from Garmin Connect"
                value={profile.garmin_model}
                onChange={(e) =>
                  setProfile({ ...profile, garmin_model: e.target.value })
                }
              />
            </label>
            <label>
              Height ({prefs.height_unit})
              <input
                type="number"
                min={30 * heightFactor(prefs.height_unit)}
                max={260 * heightFactor(prefs.height_unit)}
                step="any"
                value={display(
                  profile.height_cm,
                  heightFactor(prefs.height_unit),
                )}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    height_cm: e.target.value
                      ? Number(e.target.value) / heightFactor(prefs.height_unit)
                      : null,
                  })
                }
              />
            </label>
            <label>
              Weight ({prefs.weight_unit})
              <input
                type="number"
                min={10 * weightFactor(prefs.weight_unit)}
                max={500 * weightFactor(prefs.weight_unit)}
                step="any"
                value={display(
                  profile.weight_kg,
                  weightFactor(prefs.weight_unit),
                )}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    weight_kg: e.target.value
                      ? Number(e.target.value) / weightFactor(prefs.weight_unit)
                      : null,
                  })
                }
              />
            </label>
            <label>
              Age
              <input
                type="number"
                min={1}
                max={120}
                value={profile.age ?? ""}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    age: e.target.value ? Number(e.target.value) : null,
                  })
                }
              />
            </label>
            <label>
              Distance & pace units
              <select
                value={profile.units}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    units: e.target.value as Profile["units"],
                  })
                }
              >
                <option value="metric">Kilometres · min/km</option>
                <option value="imperial">Miles · min/mi</option>
              </select>
            </label>
            <label>
              Weight units
              <select
                aria-label="Weight units"
                value={prefs.weight_unit}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    weight_unit: e.target.value as Profile["weight_unit"],
                  })
                }
              >
                <option value="kg">Kilograms (kg)</option>
                <option value="lb">Pounds (lb)</option>
                <option value="st">Stone (st, decimal)</option>
              </select>
            </label>
            <label>
              Height units
              <select
                aria-label="Height units"
                value={prefs.height_unit}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    height_unit: e.target.value as Profile["height_unit"],
                  })
                }
              >
                <option value="cm">Centimetres (cm)</option>
                <option value="in">Inches (in)</option>
              </select>
            </label>
            <label>
              Elevation units
              <select
                aria-label="Elevation units"
                value={prefs.elevation_unit}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    elevation_unit: e.target.value as Profile["elevation_unit"],
                  })
                }
              >
                <option value="m">Metres (m)</option>
                <option value="ft">Feet (ft)</option>
              </select>
            </label>
            <label>
              Speed units
              <select
                aria-label="Speed units"
                value={prefs.speed_unit}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    speed_unit: e.target.value as Profile["speed_unit"],
                  })
                }
              >
                <option value="km/h">Kilometres per hour (km/h)</option>
                <option value="mph">Miles per hour (mph)</option>
                <option value="m/s">Metres per second (m/s)</option>
              </select>
            </label>
            <label>
              Timezone
              <input
                required
                list="timezone-options"
                placeholder="Search a city or region, e.g. Asia/Kolkata"
                value={profile.timezone}
                onChange={(e) =>
                  setProfile({ ...profile, timezone: e.target.value })
                }
              />
            </label>
            <datalist id="timezone-options">
              {timezones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replaceAll("_", " ")}
                </option>
              ))}
            </datalist>
            <p className="hint">
              Search a city or region. Named timezones automatically follow
              daylight-saving changes. Your timezone sets today and date
              defaults; Garmin’s recorded local activity dates stay unchanged.
            </p>
            <label>
              Weekly running goal ({profile.units === "imperial" ? "mi" : "km"})
              <input
                required
                type="number"
                min={0.1 * goalFactor}
                max={500 * goalFactor}
                step="any"
                value={display(profile.weekly_goal_km, goalFactor)}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    weekly_goal_km: Number(e.target.value) / goalFactor,
                  })
                }
              />
            </label>
          </div>
          <p className="hint">
            All model names are accepted. Metric availability comes from the
            data Garmin returns. Choose a preset or mix units to suit your
            training. Stone uses decimals: 10.5 st means 10 stone 7 pounds.
            Running dynamics retain standard cm/ms units; heart rate stays in
            bpm and energy in kcal.
          </p>
          <button className="button primary" disabled={saving}>
            <Save size={16} />
            {saving ? "Saving…" : "Save profile"}
          </button>
        </form>
      </section>
      <section className="card connection-card">
        <div className="card-heading">
          <div>
            <div className="eyebrow">BRING YOUR TRAINING HOME</div>
            <h2>Connect Garmin</h2>
            <p>One account. Read access. No AI subscription needed.</p>
          </div>
          <span className="feature-icon">
            <Plug size={21} />
          </span>
        </div>
        <div className="connection-state">
          <span className={`status-dot ${connected ? "connected" : ""}`} />
          <span>
            {status.credentials?.cleanup_required
              ? "Legacy cleanup required · run the terminal sign-in command"
              : status.credentials?.disabled
                ? "Garmin disconnected · imported data remains available"
                : connected
                  ? "Connection verified"
                  : status.last_sync
                    ? "Previously synced · check connection to verify"
                    : "Ready for first connection"}
          </span>
          <button
            className="button secondary"
            disabled={
              busy ||
              status.credentials?.disabled ||
              status.credentials?.cleanup_required
            }
            onClick={check}
          >
            <Plug size={15} />
            {checking ? "Checking…" : "Check connection"}
          </button>
        </div>
        <p className="hint">
          Garmin tokens are saved separately from fitness data: Docker uses the
          dedicated garmin_credentials volume; native installs use your private
          nowhere application-data folder. Tokens are not encrypted by this app.
          Keep them out of shared folders and cloud backups. Use full-disk
          encryption.
        </p>
        {status.credentials?.error && (
          <p role="alert">{status.credentials.error}</p>
        )}
        {status.credentials?.retained_legacy_copy && (
          <p role="alert">
            A legacy token copy was retained during setup. Disconnect cannot
            remove that copy; follow the terminal cleanup instructions.
          </p>
        )}
        {status.credentials?.remote && (
          <p className="hint">
            Disconnect disables this app’s remote MCP access. Delete tokens
            separately on the remote server; copies elsewhere are not revoked.
          </p>
        )}
        <button
          className="button secondary"
          disabled={busy}
          onClick={() => setConfirmDisconnect(true)}
        >
          Disconnect Garmin
        </button>
        {confirmDisconnect && (
          <div role="group" aria-label="Confirm Garmin disconnect">
            <p>
              Remove this app’s saved Garmin sign-in. Your imported fitness data
              stays on this computer. This does not revoke tokens copied
              elsewhere or remove backups.
            </p>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => changeConnection("disconnect")}
            >
              Confirm disconnect
            </button>
            <button
              className="button secondary"
              disabled={disconnecting}
              onClick={() => setConfirmDisconnect(false)}
            >
              Cancel
            </button>
          </div>
        )}
        {status.credentials?.remote && status.credentials.disabled && (
          <button
            className="button secondary"
            disabled={busy || status.credentials.cleanup_required}
            onClick={() => changeConnection("enable-remote")}
          >
            Enable remote connection
          </button>
        )}
        {busy && (
          <p className="hint">
            Wait for the current Garmin operation to finish before
            disconnecting.
          </p>
        )}
        <div className="segmented setup-toggle">
          <button
            className={setup === "docker" ? "active" : ""}
            onClick={() => setSetup("docker")}
          >
            Docker setup
          </button>
          <button
            className={setup === "native" ? "active" : ""}
            onClick={() => setSetup("native")}
          >
            Native setup
          </button>
        </div>
        <ol className="setup-steps">
          <li>
            <strong>Authenticate in your terminal</strong>
            <p>Enter your Garmin email, password and MFA code when prompted.</p>
            <code>
              {setup === "docker"
                ? "docker compose run --rm app python scripts/auth.py"
                : "python scripts/auth.py"}
            </code>
            <small>
              Native setup: activate your Python environment first. Full
              installation steps are in README.md.
            </small>
          </li>
          <li>
            <strong>Check the connection</strong>
            <p>
              The app uses saved tokens. If your session expires, repeat
              authentication.
            </p>
          </li>
          <li>
            <strong>Import your history</strong>
            <p>Run the full history import to make startup sync available.</p>
          </li>
        </ol>
        <form onSubmit={saveSyncPreferences}>
          <h3>Startup sync</h3>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={syncPrefs.startup_enabled}
              disabled={savingSyncPrefs}
              onChange={(e) =>
                setSyncPrefs({
                  ...syncPrefs,
                  startup_enabled: e.target.checked,
                })
              }
            />
            Sync when the app starts
          </label>
          {!status.full_history_complete && (
            <div className="notice" role="status">
              <strong>Important:</strong> Startup sync will wait until a full
              history import succeeds.
            </div>
          )}
          <div className="form-grid">
            <label>
              Startup sync timeframe
              <select
                value={syncPrefs.startup_days}
                disabled={!syncPrefs.startup_enabled || savingSyncPrefs}
                onChange={(e) =>
                  setSyncPrefs({
                    ...syncPrefs,
                    startup_days: Number(
                      e.target.value,
                    ) as SyncPreferences["startup_days"],
                  })
                }
              >
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
              </select>
            </label>
          </div>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={syncPrefs.include_health}
              disabled={savingSyncPrefs}
              onChange={(e) =>
                setSyncPrefs({ ...syncPrefs, include_health: e.target.checked })
              }
            />
            Include daily health and recovery
          </label>
          <button className="button" disabled={savingSyncPrefs}>
            <Save size={16} /> Save sync preferences
          </button>
          {syncPrefsMessage && <p role="status">{syncPrefsMessage}</p>}
          {syncPrefsError && <p role="alert">{syncPrefsError}</p>}
        </form>
        <h3>Manual sync</h3>
        <p className="hint">
          A full refresh can take a while. Daily health starts at the earliest
          known activity or health record. Use selected dates to pull earlier
          health data.
        </p>
        <button
          className="button primary"
          disabled={busy}
          onClick={() => syncFromSettings(true)}
        >
          <RefreshCw size={16} className={status.sync.running ? "spin" : ""} />
          {status.full_history_complete
            ? "Refresh all history"
            : "Import all history"}
        </button>
        <div className="form-grid">
          <label>
            From
            <input
              type="date"
              value={start}
              max={end}
              required
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            To
            <input
              type="date"
              value={end}
              min={start}
              max={status.today}
              required
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
        </div>
        <button
          className="button"
          disabled={
            busy ||
            !status.last_sync ||
            !start ||
            !end ||
            start > end ||
            end > status.today
          }
          onClick={() => syncFromSettings(false)}
        >
          Sync selected dates
        </button>
        {status.last_sync && (
          <p className="hint">
            Last successful sync:{" "}
            {new Date(status.last_sync).toLocaleString("en-GB", {
              timeZone: profile.timezone,
            })}
          </p>
        )}
        {status.sync.error && (
          <div className="alert" role="alert">
            {status.sync.error}
          </div>
        )}
        {status.sync.warnings.length > 0 && (
          <details className="raw-details">
            <summary>Sync warnings ({status.sync.warnings.length})</summary>
            <ul>
              {status.sync.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </details>
        )}
      </section>
      {data && Object.keys(data.metric_statuses || {}).length > 0 && (
        <section className="card">
          <div className="card-heading">
            <div>
              <div className="eyebrow">OPTIONAL GARMIN METRICS</div>
              <h2>Metric availability & connection results</h2>
            </div>
          </div>
          <p className="hint">
            Unsupported and unrecorded metrics are informational. Only
            authentication failures require signing in again. Results reflect
            the most recent request, rather than all device capabilities.
          </p>
          <div className="metric-status-list">
            {Object.entries(data.metric_statuses).map(([name, result]) => (
              <div key={name}>
                <strong>
                  {name.replace(/^get_/, "").replaceAll("_", " ")}
                </strong>
                <span className="metric-status">
                  {result.state.replaceAll("_", " ")}
                </span>
                <p>{result.message}</p>
                <small>
                  Checked {new Date(result.checked_at).toLocaleString()}
                </small>
              </div>
            ))}
          </div>
        </section>
      )}
      <section className="card">
        <div className="card-heading">
          <div>
            <div className="eyebrow">BUILT AROUND YOUR DEVICE</div>
            <h2>Devices & metric coverage</h2>
            <p>Availability is observed across your imported activities.</p>
          </div>
          <span className="feature-icon">
            <Watch size={21} />
          </span>
        </div>
        {data?.devices.length ? (
          <div className="device-list">
            {data.devices.map((d, i) => (
              <div className="device" key={i}>
                <Watch size={25} />
                <div>
                  <strong>{d.device_name || d.model || "Garmin device"}</strong>
                  <small>
                    {source === "demo"
                      ? "Illustrative device"
                      : d.is_primary
                        ? "Primary Garmin device"
                        : "Connected Garmin device"}
                  </small>
                </div>
                {d.last_sync_time && (
                  <small>Device sync: {dateLabel(d.last_sync_time)}</small>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="hint">
            Your devices appear after a connection check or sync. Unknown and
            older models are supported through available data.
          </p>
        )}
        <div className="coverage-list">
          {data?.capabilities.map((c) => (
            <div key={c.key}>
              <span>{c.label}</span>
              <span
                className={`coverage-badge ${c.state === "available" ? "available" : ""}`}
              >
                {c.state === "available"
                  ? `${fmt(c.count)} recorded`
                  : "Not observed"}
              </span>
            </div>
          ))}
        </div>
        <p className="hint">
          “Not observed” can mean unsupported, disabled, accessory-dependent or
          absent from imported history. We do not infer support from a model
          name alone.
        </p>
      </section>
      <section className="card">
        <div className="card-heading">
          <div>
            <div className="eyebrow">YOUR DATA, YOUR CHOICE</div>
            <h2>Data & portability</h2>
          </div>
          <span className="feature-icon">
            <Database size={21} />
          </span>
        </div>
        <div className="data-source">
          <div>
            <strong>
              {source === "demo"
                ? "Exploring demo data"
                : "Viewing your Garmin data"}
            </strong>
            <p>Demo records and Garmin records are stored separately.</p>
          </div>
          <button
            className="button secondary"
            onClick={() => onSource(source === "demo" ? "live" : "demo")}
          >
            Use {source === "demo" ? "Garmin" : "demo"} data
            <ArrowRight size={15} />
          </button>
        </div>
        <div className="export-actions">
          <a
            className="button secondary"
            href={`/api/export?source=${source}&format=csv`}
          >
            <Download size={16} />
            Export activities · CSV
          </a>
          <a
            className="button secondary"
            href={`/api/export?source=${source}&format=json`}
          >
            <Download size={16} />
            Export dataset · JSON
          </a>
          <a className="button secondary" href="/api/backup">
            <Database size={16} />
            Download database backup
          </a>
        </div>
        <p className="hint">
          The database backup includes your profile, cached datasets and local
          classifications. Garmin authentication tokens are separate;
          authenticate again when moving to a new machine. See README.md for
          restore instructions.
        </p>
      </section>
    </div>
  );
}
