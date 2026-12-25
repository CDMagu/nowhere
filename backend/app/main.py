import calendar
import asyncio
import csv
import io
import json
import os
import sqlite3
import tempfile
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError, available_timezones
from dotenv import load_dotenv
ENV_FILE = Path(__file__).resolve().parents[2] / '.env'
if ENV_FILE.is_file() and not ENV_FILE.is_symlink():
    ENV_FILE.chmod(0o600)
load_dotenv(ENV_FILE)
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StrictBool, field_validator
from . import store, sync, credentials, strength
from .races import DISTANCES, prediction_history, capture_prediction
from uuid import uuid4
from .analytics import dashboard, normalize
from .demo import seed
from .garmin import ALLOWED, GarminError, adapter
from .security import LocalSecurityMiddleware, csv_safe

DEFAULT_PROFILE = {'first_name': '', 'height_cm': None, 'weight_kg': None, 'age': None,
    'garmin_model': '', 'units': 'metric', 'timezone': os.getenv('APP_TIMEZONE', 'UTC'), 'weekly_goal_km': 30}

def today():
    profile = store.setting('profile', DEFAULT_PROFILE)
    return datetime.now(ZoneInfo(profile['timezone'])).date()

@asynccontextmanager
async def lifespan(app):
    store.init()
    seed(today())
    saved = store.setting('sync_state')
    if saved:
        sync.state.update(saved)
        if saved.get('running'):
            sync.state.update(running=False, phase='Interrupted; retry sync to resume')
    preferences = sync_preferences()
    if preferences.startup_enabled and store.setting('full_history_complete'):
        end = today()
        try:
            await start_sync(SyncRequest(
                start_date=end - timedelta(days=preferences.startup_days - 1),
                end_date=end, include_health=preferences.include_health, import_all=False,
            ))
        except HTTPException as exc:
            if not sync.task or sync.task.done():
                sync.state.update(error=exc.detail, phase='Startup sync skipped')
    yield
    if sync.task and not sync.task.done():
        sync.task.cancel()
        try:
            await sync.task
        except asyncio.CancelledError:
            pass

app = FastAPI(title='nowhere Garmin Analytics', lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(LocalSecurityMiddleware)
app.include_router(strength.router)

Source = Literal['demo', 'live']

class Profile(BaseModel):
    first_name: str = Field(default='', max_length=60)
    height_cm: float | None = Field(default=None, ge=30, le=260)
    weight_kg: float | None = Field(default=None, ge=10, le=500)
    age: int | None = Field(default=None, ge=1, le=120)
    garmin_model: str = Field(default='', max_length=120)
    units: Literal['metric', 'imperial'] = 'metric'
    weight_unit: Literal['kg', 'lb', 'st'] | None = None
    height_unit: Literal['cm', 'in'] | None = None
    elevation_unit: Literal['m', 'ft'] | None = None
    speed_unit: Literal['km/h', 'mph', 'm/s'] | None = None
    timezone: str = 'UTC'
    weekly_goal_km: float = Field(default=30, gt=0, le=500)

    @field_validator('timezone')
    @classmethod
    def valid_zone(cls, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError('Use an IANA timezone, e.g. UTC')
        return value

class SyncRequest(BaseModel):
    start_date: date | None = None
    end_date: date | None = None
    include_health: bool = True
    import_all: bool | None = None

class SyncPreferences(BaseModel):
    startup_enabled: bool = False
    startup_days: Literal[7, 30, 90] = 7
    include_health: bool = True

def sync_preferences():
    return SyncPreferences(**store.setting('sync_preferences', {}))

@app.put('/api/sync/preferences')
def update_sync_preferences(preferences: SyncPreferences):
    store.set_setting('sync_preferences', preferences.model_dump())
    return preferences

@app.get('/api/timezones')
def timezones():
    return sorted(available_timezones() | {'UTC'})

@app.get('/api/status')
def status():
    return {'sync': sync.state, 'last_sync': store.setting('last_sync'), 'profile': store.setting('profile', DEFAULT_PROFILE),
        'sync_preferences': sync_preferences(), 'full_history_complete': store.setting('full_history_complete', False),
        'live_count': len(store.records('live', 'activity')), 'today': today().isoformat(),
        'mcp_transport': 'http' if os.getenv('GARMIN_MCP_URL') else 'stdio',
        'credentials': credentials.status(), 'garmin_busy': sync.operation_lock.locked() or sync.state['running']}

def credential_operation():
    if sync.operation_lock.locked() or sync.state['running'] or (sync.task and not sync.task.done()):
        raise HTTPException(409, 'A Garmin operation is running. Wait until it finishes.')

@app.post('/api/garmin/disconnect')
async def disconnect_garmin():
    credential_operation()
    async with sync.operation_lock:
        try:
            with credentials.lock():
                credentials.disconnect()
        except credentials.CredentialBusy:
            raise HTTPException(409, 'Another Garmin operation is running. Wait until it finishes.') from None
        except (credentials.CredentialError, OSError):
            raise HTTPException(503, 'Garmin access is disabled where possible, but credential cleanup is incomplete. Check storage permissions and run scripts/auth.py for legacy cleanup.') from None
    return {'disconnected': True, 'credentials': credentials.status()}

@app.post('/api/garmin/enable-remote')
async def enable_remote_garmin():
    credential_operation()
    if not os.getenv('GARMIN_MCP_URL', '').strip():
        raise HTTPException(409, 'No remote MCP connection is configured.')
    async with sync.operation_lock:
        try:
            with credentials.lock():
                if credentials.status()['cleanup_required']:
                    raise HTTPException(409, 'Run scripts/auth.py for legacy cleanup first.')
                credentials.enable()
        except credentials.CredentialBusy:
            raise HTTPException(409, 'Another Garmin operation is running.') from None
        except (credentials.CredentialError, OSError):
            raise HTTPException(503, 'Unable to enable remote access. Check credential storage permissions.') from None
    return {'enabled': True}

@app.put('/api/profile')
def update_profile(profile: Profile):
    data = profile.model_dump()
    data['first_name'] = data['first_name'].strip()
    data['garmin_model'] = data['garmin_model'].strip()
    store.set_setting('profile', data)
    return data

def favourite_ids(source: Source):
    return {entry['name'] for entry in store.named_records(source, 'favourite')}


def include_favourites(activities, ids):
    for activity in activities:
        activity['favourite'] = activity['id'] in ids


@app.get('/api/dashboard')
def get_dashboard(source: Source = 'demo', days: int = Query(28, ge=1, le=3650), sport: Literal['all', 'running', 'football', 'strength'] = 'all', end: date | None = None, timeframe: Literal['daily', 'biweekly', 'monthly', 'six_months', 'year', 'all'] | None = None):
    current = today()
    end = end or current
    if not date(1970, 1, 1) <= end <= current:
        raise HTTPException(422, 'Choose an end date between 1970 and today.')
    if source == 'demo':
        seed(current)
    activities = [normalize(a) for a in store.records(source, 'activity')]
    include_favourites(activities, favourite_ids(source))
    overrides = store.setting('sport_overrides', {})
    if source == 'live':
        for a in activities:
            a['sport'] = overrides.get(a['id'], a['sport'])
    health = store.records(source, 'health')
    if timeframe in {'daily', 'biweekly'}:
        days = 1 if timeframe == 'daily' else 14
    elif timeframe in {'monthly', 'six_months', 'year'}:
        months = {'monthly': 1, 'six_months': 6, 'year': 12}[timeframe]
        index = end.year * 12 + end.month - 1 - months
        year, month = divmod(index, 12)
        earlier = date(year, month + 1, min(end.day, calendar.monthrange(year, month + 1)[1]))
        days = (end - earlier).days
    elif timeframe == 'all':
        dates = [a['start_time'][:10] for a in activities if sport == 'all' or a['sport'] == sport] + [h['date'] for h in health]
        dates = [d for d in dates if d <= end.isoformat()]
        earliest = date.fromisoformat(min(dates)) if dates else end
        days = (end - earliest).days + 1
    result = dashboard(activities, health, end, days, sport)
    result['metric_statuses'] = store.setting('metric_statuses', {}) if source == 'live' else {}
    result['timeframe'] = timeframe or f'{days}_days'
    if timeframe == 'all':
        result['delta'] = {key: None for key in result['delta']}

    result.update(source=source, devices=store.get(source, 'devices', 'all') or [], extras=store.named_records(source, 'extra'))
    # This week's goal always uses the actual local calendar week.
    monday = (current - timedelta(days=current.weekday())).isoformat()
    result['week_distance_date'] = current.isoformat()
    result['week_distance_km'] = sum(
        a.get('distance_meters') or 0 for a in activities
        if a['sport'] == 'running' and monday <= a['start_time'][:10] <= result['week_distance_date']
    ) / 1000
    return result

@app.get('/api/activities/{ident}')
async def activity(ident: str, source: Source = 'demo', refresh: bool = False):
    base = store.get(source, 'activity', ident)
    if not base:
        raise HTTPException(404, 'Activity not found')
    cached = store.get(source, 'detail', ident) or {'activity': base}
    if source == 'live' and refresh:
        if sync.state['running'] or sync.operation_lock.locked():
            raise HTTPException(409, 'Wait for the current Garmin operation before loading splits.')
        try:
            cached = await sync.detail(ident)
            base = store.get(source, 'activity', ident) or base
        except GarminError as exc:
            raise HTTPException(409 if exc.code == 'busy' else 503, str(exc))
    detail = cached.get('activity') or {}
    cached['activity'] = normalize({**base, **detail, 'type': base.get('type') or detail.get('type')})
    if source == 'live':
        cached['activity']['sport'] = store.setting('sport_overrides', {}).get(ident, cached['activity']['sport'])
    cached['activity']['favourite'] = store.get(source, 'favourite', ident) is True
    return cached

class FavouriteUpdate(BaseModel):
    favourite: StrictBool

@app.put('/api/activities/{ident}/favourite')
def update_favourite(ident: str, body: FavouriteUpdate, source: Source = 'live'):
    with store.connect() as db:
        if body.favourite:
            # Favourite rows live separately, so sync can replace activity payloads freely.
            cursor = db.execute("""
                INSERT INTO records (source, kind, id, payload)
                SELECT source, 'favourite', id, 'true' FROM records
                WHERE source=? AND kind='activity' AND id=?
                ON CONFLICT(source, kind, id) DO UPDATE SET payload=excluded.payload
            """, (source, ident))
            if cursor.rowcount == 0:
                raise HTTPException(404, 'Activity not found.')
        else:
            db.execute("DELETE FROM records WHERE source=? AND kind='favourite' AND id=?", (source, ident))
    return {'favourite': body.favourite}

class SportOverride(BaseModel):
    sport: Literal['running', 'football', 'strength', 'other']

@app.put('/api/activities/{ident}/sport')
def override_sport(ident: str, body: SportOverride):
    if not store.get('live', 'activity', ident):
        raise HTTPException(404, 'Activity not found')
    overrides = store.setting('sport_overrides', {})
    overrides[ident] = body.sport
    store.set_setting('sport_overrides', overrides)
    return {'sport': body.sport}

@app.post('/api/connection')
async def check_connection():
    if sync.state['running'] or sync.operation_lock.locked():
        raise HTTPException(409, 'A Garmin operation is already using the connection.')
    try:
        async with sync.operation_lock, adapter() as client:
            devices = await client.call('get_devices')
            if isinstance(devices, list):
                store.put('live', 'devices', 'all', devices)
            return {'connected': True, 'devices': devices, 'tools': sorted(client.names & ALLOWED)}
    except GarminError as exc:
        raise HTTPException(409 if exc.code == 'busy' else 503, str(exc))

@app.post('/api/sync', status_code=202)
async def start_sync(body: SyncRequest):
    if sync.operation_lock.locked() or (sync.task and not sync.task.done()):
        raise HTTPException(409, 'A sync is already running.')
    try:
        credentials.require_access()
    except credentials.CredentialError as exc:
        raise HTTPException(409, str(exc)) from None
    end = body.end_date or today()
    last = store.setting('last_activity_end')
    import_all = body.import_all if body.import_all is not None else not last and body.start_date is None
    start = date(1970, 1, 1) if import_all else body.start_date or (date.fromisoformat(last) - timedelta(days=7) if last else end - timedelta(days=27))
    if start < date(1970, 1, 1) or start > end or end > today() or (not import_all and (end - start).days > 3650):
        raise HTTPException(422, 'Choose a past date range of up to 10 years.')
    sync.state.update(running=True, phase='Starting sync', warnings=[], error=None)
    sync.task = asyncio.create_task(sync.run(start, end, body.include_health, import_all=import_all))
    return {'started': True, 'start': start.isoformat(), 'end': end.isoformat(), 'import_all': import_all}

@app.get('/api/export')
def export(source: Source = 'live', format: Literal['csv', 'json'] = 'csv'):
    activities = [normalize(a) for a in store.records(source, 'activity')]
    if source == 'live':
        overrides = store.setting('sport_overrides', {})
        for activity in activities:
            activity['sport'] = overrides.get(activity['id'], activity['sport'])
    if format == 'json':
        ids = favourite_ids(source)
        include_favourites(activities, ids)
        payload = {'version': 1, 'source': source, 'profile': store.setting('profile', DEFAULT_PROFILE) if source == 'live' else {**DEFAULT_PROFILE, 'timezone': 'UTC'},
                   'activities': activities, 'health': store.records(source, 'health'), 'devices': store.get(source, 'devices', 'all'), 'extras': store.records(source, 'extra'), 'race_predictions': store.records(source, 'race_prediction'),
                   'official_races': store.records(source, 'official_race'), 'race_goals': store.records(source, 'race_goal'),
                   'strength': strength.export(source), 'favourite_activity_ids': sorted(ids), 'planned_race': store.get(source, 'planned_race', 'upcoming')}
        return Response(json.dumps(payload, indent=2), media_type='application/json', headers={'Content-Disposition': f'attachment; filename="nowhere-{source}.json"'})
    columns = ['id', 'name', 'type', 'sport', 'start_time', 'distance_meters', 'duration_seconds', 'pace_seconds_km', 'avg_hr_bpm', 'max_hr_bpm', 'calories', 'elevation_gain_meters', 'avg_cadence', 'avg_power_watts', 'training_load']
    out = io.StringIO(); writer = csv.DictWriter(out, fieldnames=columns, extrasaction='ignore'); writer.writeheader()
    for row in activities:
        # Neutralize spreadsheet formulas in imported activity names.
        writer.writerow({k: csv_safe(v) for k, v in row.items()})
    return Response(out.getvalue(), media_type='text/csv', headers={'Content-Disposition': f'attachment; filename="nowhere-{source}.csv"'})

@app.get('/api/backup')
def backup():
    # SQLite's online backup API includes committed WAL records.
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / 'backup.sqlite3'
        destination = sqlite3.connect(path)
        try:
            with store.connect() as connection:
                connection.backup(destination)
            # Make the downloaded database self-contained without WAL sidecars.
            destination.execute('PRAGMA journal_mode=DELETE')
        finally:
            destination.close()
        data = path.read_bytes()
    return Response(data, media_type='application/octet-stream', headers={'Content-Disposition': 'attachment; filename="nowhere-backup.sqlite3"'})

@app.get('/api/health')
def healthcheck():
    return {'status': 'ok'}

RaceDistance = Literal['5k', '10k', 'half', 'marathon']

class PlannedRace(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    race_date: date
    distance: RaceDistance

class RaceResult(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    race_date: date
    distance: RaceDistance
    time_seconds: int = Field(ge=60, le=172800)
    timing: Literal['chip', 'gun', 'manual'] = 'chip'
    location: str = Field(default='', max_length=120)
    notes: str = Field(default='', max_length=2000)
    activity_id: str | None = Field(default=None, max_length=180)

class RaceGoal(BaseModel):
    time_seconds: int = Field(ge=60, le=172800)

@app.post('/api/race-predictions/refresh')
async def refresh_race_predictions():
    if sync.state['running'] or sync.operation_lock.locked():
        raise HTTPException(409, 'A Garmin operation is already using the connection.')
    try:
        async with sync.operation_lock, adapter() as client:
            value = await client.call('get_race_predictions')
            snapshot = capture_prediction(value, today().isoformat())
            if snapshot is None:
                raise HTTPException(503, 'Garmin did not return usable race predictions. Your saved history is preserved.')
            store.put('live', 'extra', 'get_race_predictions', {'date': today().isoformat(), 'data': value})
            return snapshot
    except GarminError as exc:
        raise HTTPException(409 if exc.code == 'busy' else 503, str(exc))

@app.get('/api/races')
def race_dashboard(source: Source = 'demo', start: date | None = None, end: date | None = None):
    end = end or today()
    if end > today() or end < date(1970, 1, 1) or (start and (start > end or start < date(1970, 1, 1))):
        raise HTTPException(422, 'Choose a valid past date range.')
    history, legacy = prediction_history(source)
    eligible = [p for p in history if p['date'] <= end.isoformat()]
    results = sorted(store.records(source, 'official_race'), key=lambda r: r['race_date'], reverse=True)
    for result in results:
        prior = [p for p in history if p['date'] <= result['race_date'] and p['times'].get(result['distance'])]
        result['prediction'] = prior[-1] if prior else None
    return {'history': [p for p in eligible if not start or p['date'] >= start.isoformat()],
            'latest': eligible[-1] if eligible else legacy if legacy and not legacy['date'] and end == today() else None,
            'latest_by_distance': {key: next((p for p in reversed(eligible) if p['times'].get(key)), None) for key in DISTANCES},
            'results': results, 'goals': {g['distance']: g['time_seconds'] for g in store.records(source, 'race_goal')},
            'planned_race': store.get(source, 'planned_race', 'upcoming')}


@app.put('/api/planned-race')
def save_planned_race(race: PlannedRace):
    name = race.name.strip()
    if not name:
        raise HTTPException(422, 'Enter a race name.')
    payload = {**race.model_dump(mode='json'), 'name': name}
    if race.race_date < today():
        # Edit the existing date without recreating a plan removed by another request.
        with store.connect() as db:
            cursor = db.execute("""
                UPDATE records SET payload=?
                WHERE source='live' AND kind='planned_race' AND id='upcoming'
                    AND json_extract(payload, '$.race_date')=?
            """, (json.dumps(payload), payload['race_date']))
            if not cursor.rowcount:
                raise HTTPException(422, 'Choose today or a future race date.')
    else:
        store.put('live', 'planned_race', 'upcoming', payload)
    return payload


@app.delete('/api/planned-race', status_code=204)
def clear_planned_race():
    with store.connect() as db:
        db.execute("DELETE FROM records WHERE source='live' AND kind='planned_race' AND id='upcoming'")

def validate_race(result: RaceResult):
    if result.race_date > today() or result.race_date < date(1970, 1, 1):
        raise HTTPException(422, 'Official results must have a past or current race date.')
    if not result.name.strip():
        raise HTTPException(422, 'Enter a race name.')
    if result.activity_id:
        activity = store.get('live', 'activity', result.activity_id)
        overrides = store.setting('sport_overrides', {})
        if not activity or overrides.get(result.activity_id, normalize(activity)['sport']) != 'running':
            raise HTTPException(422, 'Link a running activity from your own imported history.')
    return {**result.model_dump(mode='json'), 'name': result.name.strip(), 'location': result.location.strip()}

@app.post('/api/races', status_code=201)
def add_race(result: RaceResult):
    payload = {**validate_race(result), 'id': str(uuid4())}
    store.put('live', 'official_race', payload['id'], payload)
    return payload

@app.put('/api/races/{race_id}')
def edit_race(race_id: str, result: RaceResult):
    if not store.get('live', 'official_race', race_id):
        raise HTTPException(404, 'Race result not found.')
    payload = {**validate_race(result), 'id': race_id}
    store.put('live', 'official_race', race_id, payload)
    return payload

@app.delete('/api/races/{race_id}', status_code=204)
def delete_race(race_id: str):
    with store.connect() as db:
        cursor = db.execute("DELETE FROM records WHERE source='live' AND kind='official_race' AND id=?", (race_id,))
        if not cursor.rowcount:
            raise HTTPException(404, 'Race result not found.')

@app.put('/api/race-goals/{distance}')
def set_race_goal(distance: RaceDistance, goal: RaceGoal):
    store.put('live', 'race_goal', distance, {'distance': distance, 'time_seconds': goal.time_seconds})
    return {'distance': distance, 'time_seconds': goal.time_seconds}

@app.delete('/api/race-goals/{distance}', status_code=204)
def clear_race_goal(distance: RaceDistance):
    with store.connect() as db:
        db.execute("DELETE FROM records WHERE source='live' AND kind='race_goal' AND id=?", (distance,))


DIST = Path(__file__).resolve().parents[2] / 'frontend' / 'dist'
if DIST.exists():
    app.mount('/assets', StaticFiles(directory=DIST / 'assets'), name='assets')
    @app.get('/{path:path}')
    def frontend(path: str):
        if path.startswith('api/'):
            raise HTTPException(404)
        file = DIST / path
        if path == 'favicon.svg':
            return FileResponse(file)
        return FileResponse(DIST / 'index.html')


