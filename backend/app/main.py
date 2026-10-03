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
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from dotenv import load_dotenv
ENV_FILE = Path(__file__).resolve().parents[2] / '.env'
if ENV_FILE.is_file() and not ENV_FILE.is_symlink():
    ENV_FILE.chmod(0o600)
load_dotenv(ENV_FILE)
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator
from . import store, sync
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
    yield
    if sync.task and not sync.task.done():
        sync.task.cancel()
        try:
            await sync.task
        except asyncio.CancelledError:
            pass

app = FastAPI(title='nowhere Garmin Analytics', lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(LocalSecurityMiddleware)

Source = Literal['demo', 'live']

class Profile(BaseModel):
    first_name: str = Field(default='', max_length=60)
    height_cm: float | None = Field(default=None, ge=30, le=260)
    weight_kg: float | None = Field(default=None, ge=10, le=500)
    age: int | None = Field(default=None, ge=1, le=120)
    garmin_model: str = Field(default='', max_length=120)
    units: Literal['metric', 'imperial'] = 'metric'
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

@app.get('/api/status')
def status():
    return {'sync': sync.state, 'last_sync': store.setting('last_sync'), 'profile': store.setting('profile', DEFAULT_PROFILE),
        'live_count': len(store.records('live', 'activity')), 'today': today().isoformat(),
        'mcp_transport': 'http' if os.getenv('GARMIN_MCP_URL') else 'stdio'}

@app.put('/api/profile')
def update_profile(profile: Profile):
    data = profile.model_dump()
    data['first_name'] = data['first_name'].strip()
    data['garmin_model'] = data['garmin_model'].strip()
    store.set_setting('profile', data)
    return data

@app.get('/api/dashboard')
def get_dashboard(source: Source = 'demo', days: int = Query(28, ge=1, le=3650), sport: Literal['all', 'running', 'football'] = 'all', end: date | None = None, timeframe: Literal['daily', 'biweekly', 'monthly', 'six_months', 'year', 'all'] | None = None):
    end = end or today()
    if not date(1970, 1, 1) <= end <= today():
        raise HTTPException(422, 'Choose an end date between 1970 and today.')
    if source == 'demo':
        seed(today())
    activities = [normalize(a) for a in store.records(source, 'activity')]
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
    current = today()
    monday = (current - timedelta(days=current.weekday())).isoformat()
    result['week_distance_km'] = round(sum((a.get('distance_meters') or 0) / 1000 for a in activities if a['sport'] == 'running' and monday <= a['start_time'][:10] <= current.isoformat()), 2)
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
        except GarminError as exc:
            raise HTTPException(503, str(exc))
    cached['activity'] = normalize(cached.get('activity') or base)
    if source == 'live':
        cached['activity']['sport'] = store.setting('sport_overrides', {}).get(ident, cached['activity']['sport'])
    return cached

class SportOverride(BaseModel):
    sport: Literal['running', 'football', 'other']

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
        raise HTTPException(503, str(exc))

@app.post('/api/sync', status_code=202)
async def start_sync(body: SyncRequest):
    if sync.operation_lock.locked() or (sync.task and not sync.task.done()):
        raise HTTPException(409, 'A sync is already running.')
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
        payload = {'version': 1, 'source': source, 'profile': store.setting('profile', DEFAULT_PROFILE),
                   'activities': activities, 'health': store.records(source, 'health'), 'devices': store.get(source, 'devices', 'all'), 'extras': store.records(source, 'extra')}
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
