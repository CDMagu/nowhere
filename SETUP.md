# Set up nowhere on your computer

You need a Windows, Mac or Linux computer, an internet connection, and your own Garmin Connect account if you want to use real data. You can try the demo without signing in to Garmin. Your computer needs to remain on while the app imports data.

This guide uses Docker. If you prefer to install Python and Node.js yourself,
follow the [manual setup without Docker](README.md#manual-setup-without-docker).
Both methods provide the same app; manual installation is available to all users.

## 1. Install Docker

Docker runs the application's required software for you.

1. Download [Docker Desktop](https://www.docker.com/products/docker-desktop/) for Windows or Mac. Linux users can use Docker Desktop or [Docker Engine with Compose](https://docs.docker.com/engine/install/).
2. Follow the installer's instructions. Windows may ask you to enable WSL or restart; follow the prompts.
3. Open Docker Desktop and wait until it says Docker is running. Keep it running while you use nowhere.
4. Open a new terminal and run `docker --version` and `docker compose version`. Both should print a version. A Python virtual environment such as `.venv-app` does not install Docker and is not needed for the Docker setup.

On a managed work computer, you may need permission from your administrator to install Docker.

## 2. Download the app

1. On this GitHub repository's page, click the green **Code** button, then **Download ZIP**.
2. Extract the ZIP into a folder you can keep, for example a `nowhere` folder inside Documents. Do not run it from inside the ZIP.
3. Open the extracted folder. You should see `README.md`, `SETUP.md` and `compose.yaml` together.
4. Keep this folder private. After you sign in, its `data` subfolder will contain your fitness records. Sign-in tokens are stored separately.

## 3. Open a terminal in that folder

A terminal is where you paste the few commands below.

- **Windows:** open the extracted folder in File Explorer. Click its address bar, type `powershell`, and press Enter.
- **Mac:** open Terminal using Spotlight. Type `cd` followed by a space, drag the extracted folder from Finder into the Terminal window, then press Enter.
- **Linux:** right-click inside the extracted folder and choose **Open in Terminal**, if offered. Otherwise open Terminal and use `cd` to enter the folder.

Check you are in the correct folder: paste `docker compose config --services` and press Enter. It should print `app`. If it says no configuration file was found, return to the folder containing `compose.yaml`.

## 4. Start the app

Paste this command and press Enter:

```sh
docker compose up --build -d
```

The first launch downloads and builds software, so it can take several minutes. Wait until the command finishes without an error.

Open your browser and visit **http://127.0.0.1:8000**. You should see nowhere and its demo records. `127.0.0.1` means your own computer; this is not a public website.

If the browser cannot connect, check Docker is running and see the troubleshooting section below.

## 5. Sign in to your own Garmin account

In the same terminal, paste:

```sh
docker compose run --rm app python scripts/auth.py
```

Enter your Garmin email, password and any verification code when asked. Password characters may not appear while you type; that is normal. Use the same account you use in Garmin Connect.

Wait for the sign-in command to finish successfully. Credentials are entered in the terminal, not in the web app or `.env` file. Saved sign-in tokens remain on your computer so future imports can use your account.

If Garmin says you are rate limited or returns `429`, stop retrying and wait before trying again. Repeated sign-in attempts can prolong the problem.

## 6. Personalise and import

1. In the browser, open **Settings**.
2. Enter the profile information you want to use. Check your Garmin model name in Garmin Connect. Choose your local timezone and weekly running goal. Under **Measurement preset**, choose **Metric**, **Imperial** or **UK mixed**, or customise the distance/pace, weight, height, elevation and speed options. Body measurements and the running goal use your selected units. Save the profile.
3. Click **Check connection**.
4. Leave **Import all available history** checked for the first import, or uncheck it and choose **From**/**To** dates for a smaller import.
5. Leave **Include daily health and recovery** checked if you want sleep, recovery and health trends. Daily health starts at the earliest imported activity or health record. For earlier health-only records, choose custom dates in a later import.
6. Click **Import all history** or **Sync selected dates**, depending on your choice.
7. Let the import finish. Longer histories can take a while; keep Docker running. Progress appears in the app. You can still use saved records during an import.
8. Select **My Garmin** to view your own records. **Demo data** stays separate and never becomes your real history.

Missing values are normal when a device or account does not provide a measurement. If a long import is interrupted, retry the same date range and options; saved records are preserved. If Garmin rate limits the import, wait before retrying.

## 7. Explore your data

Use Overview, Running, Race centre, Football, Health & recovery and Activities to explore your records. Click an activity for details; load Garmin splits when available.

In **Race centre**, select 5K, 10K, Half marathon or Marathon to view Garmin
predictions and their saved history. Sync regularly, or click **Refresh predictions** for a quick prediction-only update;
older predictions cannot be recovered through the current MCP tool. Use **My
Garmin** to set a finish-time goal or log an official race. Enter the event's
standard distance and official finish time as `HH:MM:SS` (or `MM:SS`), then choose
chip, gun or self-timed timing. You can link an imported Garmin run, but check its
time against your official result. Saved races can be edited, deleted or exported.
The race log and personal bests include all logged results regardless of the
chart's date filter. The prediction chart follows the selected timeframe.

In **Analysis**, select sports and metrics, filter by duration, and exclude sessions you do not want in that analysis. Use the date controls for daily, biweekly, monthly, six-month, yearly or all-time views. All-time views only include records you have imported.

Use **Appearance** in the header to choose Light, Dark or System. System follows your computer's appearance setting.

## Stop and restart

To stop the app without deleting your data:

```sh
docker compose stop
```

To start it again later, open Docker and a terminal in the same folder, then run:

```sh
docker compose up -d
```

Return to **http://127.0.0.1:8000**. You normally do not need to sign in again unless Garmin expires your session.

Do not delete `data/` to stop the app. That folder is where your fitness records are kept; Garmin tokens are stored separately.

## Back up or move to another computer

1. In **Settings**, download a database backup. Store it privately: it contains your profile and health/activity records. Garmin sign-in tokens are not included.
2. On the destination computer, follow steps 1–4 once to create its folders, then stop the app with `docker compose stop`.
3. Keep a copy of any existing destination database. Copy your backup into the new app's `data` folder and name it `nowhere.sqlite3`.
4. While the app remains stopped, move any existing `nowhere.sqlite3-wal` and `nowhere.sqlite3-shm` files out of that destination data folder so old sidecars are not reused.
5. Start the app and sign in to Garmin on the new computer. Check the connection and sync.

CSV/JSON exports are useful for analysing data elsewhere; they are not complete database backups. Do not post backups, exports, `.env`, tokens or screenshots of your records in public issues or repositories.

## Update the app

Back up your database first. Keep your existing `data` folder and any local `.env` file.

If you downloaded a ZIP, stop the app, download and extract the latest ZIP separately, then copy your existing `data` folder into the new extracted folder. Keep a copy of your old folder until the update works. Use the new folder for future commands.

Docker names the credential volume using the Compose project name, which normally comes from the folder name. Extracting an update into a differently named folder may therefore use a new credential volume. Sign in again if prompted; copying `data/` does not copy tokens. Keep using the same Compose project name if you intend to reuse its credential volume. Old volumes remain until explicitly removed.

When upgrading from the previous token layout, follow [the credential cleanup instructions](#garmin-credentials-upgrades-and-disconnect) before importing again.

If you use Git, stop the app and update your checkout normally. Then run:

```sh
docker compose up --build -d
```

Do not replace your data with someone else's data folder. Each person connects their own Garmin account.

## Troubleshooting

| What you see | What to try |
| --- | --- |
| `docker` command not found | Install and open Docker Desktop, then open a new terminal. Check `docker --version`. Activating `.venv-app` does not install Docker. |
| Cannot connect to Docker / Docker daemon not running | Open Docker Desktop and wait for it to finish starting. |
| No configuration file found | Open a terminal in the folder containing `compose.yaml`. |
| App page will not open | Confirm the start command finished and Docker is running. Try refreshing after a short wait. |
| Address/port 8000 already in use | Stop another copy of the app or the program using that port, then retry. |
| Demo appears instead of my data | Select **My Garmin**, finish importing, and choose a date period containing your activities. |
| Connection or expired sign-in error | Run the sign-in command again and then **Check connection**. |
| Garmin `429` / rate limit | Wait before retrying; do not repeat sign-in attempts immediately. |
| Long import takes a while | Keep the computer and Docker running. You can start with fewer dates or skip daily health for an initial activity import. |
| Some metrics are blank | Check that your device recorded them. Not every Garmin model, activity or account provides every metric. |
| Football appears as cardio | Open that activity and classify it as football locally. Garmin Connect is not changed. |
| Permission error on Linux | Check that you own the extracted folder and its data. Use your normal computer account; ask an administrator if needed. |

For a local diagnostic, run `docker compose logs --tail=50 app`. Do not post raw logs without checking for personal information first. Report ordinary bugs through this repository's Issues tab with sensitive details removed. For suspected security problems, follow [SECURITY.md](SECURITY.md).

## Garmin credentials, upgrades and disconnect

Docker keeps sign-in tokens in the dedicated `garmin_credentials` named volume,
mounted at `/app/credentials`; normal fitness-data backups do not include it.
The actual volume name has a Compose project prefix. `docker compose down` keeps
it; `docker compose down -v` deletes it and requires signing in again.
Docker-volume or full-machine backups may still contain credentials.

Native defaults are `~/Library/Application Support/nowhere/garmin` on macOS,
`$XDG_DATA_HOME/nowhere/garmin` (or `~/.local/share/nowhere/garmin`) on Linux,
and `%LOCALAPPDATA%\nowhere\garmin` on Windows. `GARMINTOKENS` may override
this with a dedicated private directory **outside** `APP_DATA_DIR`.
Do not use shared or cloud-synced folders. Tokens are protected by permissions,
not encrypted by the app; enable full-disk encryption on your computer.

After upgrading from the old storage layout, sign in again using the normal
terminal authentication command. Remove any old `GARMINTOKENS=./data/garmin-tokens`
override first. The command removes recognised old app token files, keeps your
fitness records and requests a fresh Garmin sign-in. It also asks before deleting
`~/.garminconnect_base64` (or `GARMINTOKENS_BASE64`), which could be shared with
another Garmin tool. If you retain it, the app warns that disconnect cannot
remove that copy. Authentication no longer creates Base64 copies.

Older Docker authentication containers wrote that extra copy inside temporary
container storage; `docker compose run --rm` removes that container. Remove any
older stopped containers you deliberately retained through Docker Desktop; do
not export their files. Native home-directory copies are outside Docker's reach:
remove any old Base64 copy from the host manually if upgrading a native setup
to Docker. Do not delete credentials belonging to another application without
checking first. Unknown files and inaccessible locations require manual cleanup.

In **Settings → Disconnect Garmin**, confirm removal of the saved sign-in.
Wait for sync, connection checks or prediction refreshes to finish first.
Imported fitness records remain available. Disconnect removes known app-managed
credential files; it does not revoke tokens copied elsewhere, remove historical
backups or guarantee secure disk erasure. If cleanup fails, access stays disabled
where possible and the app reports the problem; fix permissions and retry.
To reconnect locally, run the terminal authentication command again.

For a configured remote MCP server, disconnect blocks this app's access only.
Delete credentials on that server separately. If legacy local cleanup is required,
run `python scripts/auth.py --cleanup-legacy-only` for a native installation, or
`docker compose run --rm app python scripts/auth.py --cleanup-legacy-only` for Docker,
without signing in locally. Use **Enable remote connection**
in Settings and then **Check connection** to reconnect.

Database backups and CSV/JSON exports exclude sign-in tokens. After legacy
cleanup, copying `data/` also excludes them. Restoring a database does not restore
credentials or undo disconnect. Keep all health-data backups private regardless.
