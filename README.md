# nowhere

<img width="1920" height="1080" alt="brag" src="https://github.com/user-attachments/assets/21ae478f-b14d-4057-a962-d57e95ca2c7f" />

Your Garmin training, in perspective. **nowhere** is a personal dashboard that runs on your own computer and connects to your own Garmin Connect account.

Running is the main focus, with complementary football tracking, health and recovery, and configurable personal analysis. Try the separate demo dataset before connecting your account. There is no shared account, hosted service or AI subscription to configure.

**New to this? Start with [the step-by-step Docker setup guide](SETUP.md).** It covers Windows, macOS and Linux without needing to install Python or Node.js yourself. Prefer to install without Docker? Use the [manual setup](#manual-setup-without-docker) below; it is available to all users, not just developers.

The documented installation targets are Windows, macOS and Linux. Local automated checks have been run on macOS; Docker runtime and native Windows credential permissions still need platform verification before a general release.

## What you can track

- Training totals, weekly running goals, previous-period comparisons and session history.
- Running distance, pace, heart rate, cadence, elevation, power, training load/effect and running dynamics when recorded.
- Football distance, duration, heart rate, maximum speed, calories and training load. You can classify an activity as football locally.
- In **Strength**, open a workout to load Garmin sets or use **Import strength history** to fill a date range from synced activities. Correct or add sets locally, and classify or tag them to control inclusion in analysis. From Activities, filter to Strength or reclassify an imported workout locally.
- Explore a front-and-back muscle heatmap by workout or period, compare against the previous period, and inspect the sets behind each region. Follow progress for each exercise variant through rep-matched loaded lifts, bodyweight reps or timed holds. The offline exercise library is based on the [Garmin exercise catalogue](https://connect.garmin.com/web-data/exercises/Exercises.json). Use **Load Garmin exercise catalogue** for more variants. It fetches public reference data without sending workout details. Your muscle mapping overrides always take precedence.
- Activity details, lap splits, heart-rate zones and comparisons of up to three sessions.
- In Activities, select a column heading to sort by date, distance, duration, pace or average heart rate. Select it again to reverse the order. Missing values stay at the bottom.
- Open **Distance and duration filters** in Activities to set inclusive limits for distance and minutes. Leave either limit blank for an open range. The filters use recorded values and exclude activities missing a measurement you filter on.
- Use **Export filtered CSV** in Activities to download the rows in the selected period, search and sport filter, in the displayed order. The file uses your distance and pace units. The download icon in the card heading exports all history.
- Star a session in **Activities** and use **Favourites only** to find it again. Stars are stored locally for each data source, survive sync, and appear in JSON exports and database backups.
- Sleep, HRV, resting heart rate, weight, recovery and other returned health measurements.
- Race centre for 5K, 10K, half marathon and marathon: saved Garmin prediction
  trends, finish-time goals and target pace, official race logs, personal bests,
  result comparisons, optional Garmin run links and CSV race-log exports.
- In **Race centre → Upcoming race**, plan one race with a name, date and standard distance. The countdown uses your profile timezone and shows the saved goal pace for that distance. The plan stays separate from official results and is included in JSON exports and database backups.
- Garmin training status, VO₂ max, personal records, lactate threshold and other performance metrics where supported.
- Analysis with selectable sports and measurements, session exclusions, duration filters, trends, a training calendar, cumulative distance and weekday habits.
- Daily, biweekly, monthly, six-month, yearly and all-time views, plus additional short periods.
- Compact metric explanations on hover, focus or tap; searchable worldwide timezones.
- Light, dark and system appearance; Metric, Imperial and UK mixed presets, with custom distance/pace, weight,
  height, elevation and speed units; a personalised profile.
- CSV/JSON exports and a downloadable database backup.

All Garmin model names are accepted. Available measurements depend on what your device, accessories and Garmin account actually record. A blank value means no measurement was returned; it does not automatically mean your watch lacks the feature. Unsupported optional metrics do not prevent other data from importing.

## Quick start

Install and open [Docker Desktop](https://www.docker.com/products/docker-desktop/), download this repository and extract it, then open a terminal in the extracted folder:

```sh
docker compose up --build -d
```

Open **http://127.0.0.1:8000** to try demo data. Connect your own Garmin account from the terminal:

```sh
docker compose run --rm app python scripts/auth.py
```

Enter your credentials only in the terminal. Open **Settings** in the app, save your profile and timezone, check the connection, and import your history. Select **My Garmin** to view your data. The first setup defaults to importing all activity history.

For detailed instructions, restarting, updating, troubleshooting and moving to another computer, see [SETUP.md](SETUP.md).

## Your data and privacy

Your imported records stay in the local `data/` folder. Garmin sign-in tokens are stored separately: in a dedicated Docker volume or a private native application-data directory. The app contacts Garmin through [Garmin MCP](https://github.com/Taxuspt/garmin_mcp) to retrieve your account's data. It has no application telemetry or automatic sharing service. Docker and package installers download software during setup; Garmin requires an internet connection when signing in or syncing.

Use the app on a personal computer and keep its default local address. Remote hosting, shared-account access and exposing it to a network are not supported. Protect your computer account, keep backups private, and never upload `data/`, `.env`, tokens or screenshots containing your records to GitHub. Downloaded backups and exports contain personal information; they exclude Garmin sign-in tokens.

Garmin passwords are not entered in the web app. Saved tokens allow future syncs without typing your password again. Tokens are protected by file permissions, not encrypted by the app; keep their storage out of shared folders and cloud backups.

Use **Settings → Disconnect Garmin** to disable access and remove known app-managed tokens while keeping your imported records. Wait for active Garmin operations to finish first. This does not revoke copies elsewhere or delete backups. Stopping the app or deleting `data/` alone does not remove the separate token store. See [credential locations, upgrade cleanup and reconnect instructions](SETUP.md#garmin-credentials-upgrades-and-disconnect).

The default Garmin MCP connection runs locally. If you explicitly configure `GARMIN_MCP_URL`, Garmin requests and returned data pass through that server; its storage and credentials must be managed separately.

This is an independent project, not an official Garmin product. Garmin access and metric availability can change. Use it for personal tracking; its charts and correlations are not medical advice. There is no warranty or guarantee of availability.

## Understanding the numbers

- Strength heatmap colour represents included set counts, with separate primary and secondary muscle views. A compound set can contribute to several regions. Workouts with missing sets and exercises without a muscle mapping are shown separately. Local edits, tags and mapping overrides are included in the JSON export and database backup.
- Summary pace uses measured distance and duration; overview pace includes runs only. Summary heart rate is weighted by recorded duration.
- Analysis means are per-record averages and labelled accordingly. Missing measurements remain blank rather than becoming zero.
- Weekly charts follow calendar weeks; boundary weeks may be partial. Your running goal uses Monday through today in your chosen timezone. The goal card shows the distance still needed and how many days follow today before the week ends on Sunday.
- Garmin's recorded local activity dates are preserved. Your profile timezone determines today and import defaults.
- Biweekly means a rolling 14-day window. Monthly, six-month and yearly windows use calendar-month boundaries ending on your chosen date.
- Use Previous period and Next period to move the end date by the selected range. Month and year steps keep your chosen day when possible. Today returns to the current date in your profile timezone. With All time selected, use the date picker to browse history up to a specific date.
- Race prediction history builds during sync or **Refresh predictions**; current MCP predictions cannot be
  backfilled. Garmin-provided prediction dates are kept; undated estimates use
  the observation date. One snapshot is kept per date, updated on repeat syncs.
  Official race results are entered manually with standard event distance and
  chip, gun or self-timed finish time. They stay local and are included in database
  backups and JSON exports. Personal bests use the complete local race log.
- All time means all **imported** history. Full-history activity import is paginated; daily health starts at the earliest imported activity or health record. Use a custom date range for earlier health-only history, which MCP cannot discover automatically.
- The training calendar displays at most the latest 366 selected days; other analyses use the full selected period.
- Fastest sessions compare whole-session average pace, not official segment records. Football sprint counts, possession and match events are not invented.
- Weight supports kg, lb and decimal stone (10.5 st = 10 stone 7 lb). Height
  supports cm/in, elevation m/ft, and speed km/h, mph or m/s. Raw Garmin payloads
  and full-history exports retain their labelled original units; selected analysis
  exports use your chosen units. Running dynamics retain standard cm/ms units.
- Profile weight is a current manual value and does not rewrite historical weigh-ins. Cadence is shown as returned, without guessing whether it should be doubled.

## Manual setup (without Docker)

Anyone can use this installation method. It runs the same app as Docker, but you install and manage Python and Node.js yourself. Requirements: Python 3.13 and Node.js 22 or later.

Run the following commands from the repository root to install and start the app. Installation and the frontend build are needed initially and when updating dependencies or app code, not on every restart.

macOS/Linux:

```sh
python3.13 -m venv .venv-app
source .venv-app/bin/activate
python -m pip install -r backend/requirements-lock.txt
npm --prefix frontend ci
npm --prefix frontend run build
python scripts/run.py
```

Windows PowerShell:

```powershell
py -3.13 -m venv .venv-app
.\.venv-app\Scripts\python.exe -m pip install -r backend/requirements-lock.txt
npm --prefix frontend ci
npm --prefix frontend run build
.\.venv-app\Scripts\python.exe scripts\run.py
```

Leave that terminal open while using the app, and visit **http://127.0.0.1:8000** in your browser. You can explore demo data immediately without signing in.

### Connect Garmin before your first import

With the app still running in the first terminal, open a **second terminal in the project folder** and run:

macOS/Linux:

```sh
source .venv-app/bin/activate
python scripts/auth.py
```

Windows PowerShell:

```powershell
.\.venv-app\Scripts\python.exe scripts\auth.py
```

Enter your Garmin email, password and any verification code in this second terminal. Wait for authentication to succeed, then return to the browser: **Settings → save your profile and timezone → Check connection → Import all history**. Select **My Garmin** to view your imported data. Keep the first terminal running while the import completes.

Authentication is normally a **one-time step**. App restarts and normal syncs reuse the saved tokens. Run the authentication command again only after disconnecting Garmin, an expired or invalid sign-in, or an upgrade that explicitly requires fresh authentication. See [credential storage and upgrade cleanup](SETUP.md#garmin-credentials-upgrades-and-disconnect).

### Stop and restart the manual installation

Press **Ctrl + C** in the first terminal to stop the app. On macOS/Linux, you can optionally run `deactivate` to leave the Python environment.

To start the app again, return to the project folder and run:

macOS/Linux:

```sh
source .venv-app/bin/activate
python scripts/run.py
```

Windows PowerShell:

```powershell
.\.venv-app\Scripts\python.exe scripts\run.py
```

Open **http://127.0.0.1:8000** again. You do not need to reinstall dependencies, rebuild the frontend or authenticate on a normal restart.

Optional settings are documented in `.env.example`; you do not need to create `.env` for the default setup. Do not overwrite an existing `.env` or put credentials in a public file.

## Frontend development

This section and the tests below are for contributors; they are not required to use the app. After completing the manual installation, run the backend and `npm --prefix frontend run dev` in separate terminals. Open the development URL printed by Vite. The development server proxies API requests to the local backend.

## Tests

For contributors, run these checks from the repository root after the manual installation:

```sh
.venv-app/bin/python -m pytest -q
npm --prefix frontend run build
cd frontend
npx playwright install chromium
cd ..
npm --prefix frontend run test:e2e
```

On Windows, use `.\.venv-app\Scripts\python.exe` for Python commands. Browser tests use synthetic data and a separate local server. They do not connect to a real Garmin account.

Dependency versions are locked. When reviewing a dependency update, also run `npm --prefix frontend audit` and investigate any reported advisories. The Garmin MCP source is included at a fixed upstream revision with a dependency-version adjustment and an authentication CLI option to suppress redundant Base64 tokens; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Review upgrades deliberately and rerun tests.

## License and reporting

The application is distributed under the [MIT license](LICENSE). Third-party components keep their own licenses and notices. For responsible vulnerability reporting, see [SECURITY.md](SECURITY.md). When reporting ordinary bugs, remove personal data and tokens from screenshots or logs.
