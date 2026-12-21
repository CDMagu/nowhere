import sqlite3
from datetime import date, timedelta
from backend.app import demo, store
from backend.app.analytics import normalize

def test_demo_isolation_and_empty_live(client):
    demo = client.get('/api/dashboard?source=demo').json()
    live = client.get('/api/dashboard?source=live').json()
    assert demo['summary']['sessions'] > 0
    assert live['summary']['sessions'] == 0
    assert not live['health'] and not live['devices']
    assert all(a['id'].startswith('demo-') for a in demo['activities'])
    assert client.get('/api/dashboard?source=invalid').status_code == 422
    assert client.get('/api/dashboard?days=0').status_code == 422

def test_activity_favourites_survive_refresh_and_stay_source_local(client):
    demo_data = client.get('/api/dashboard?source=demo').json()
    ident = demo_data['activities'][0]['id']
    activity = {'id': ident, 'type': 'running', 'start_time': demo_data['end']}
    store.put('live', 'activity', ident, activity)
    path = f'/api/activities/{ident}/favourite'
    assert client.put(path + '?source=demo', json={'favourite': True}).status_code == 200
    assert client.get(f'/api/activities/{ident}?source=live').json()['activity']['favourite'] is False
    assert client.put(path + '?source=live', json={'favourite': True}).status_code == 200
    store.put('live', 'activity', ident, {**activity, 'name': 'Refreshed run'})
    oldest = min(store.records('demo', 'activity'), key=lambda a: a['start_time'])['id']
    assert client.put(f'/api/activities/{oldest}/favourite?source=demo', json={'favourite': True}).status_code == 200
    demo.seed(date.fromisoformat(demo_data['end']) + timedelta(days=7))

    for source in ('demo', 'live'):
        exported = client.get(f'/api/export?source={source}&format=json').json()
        assert [a['id'] for a in exported['activities'] if a['favourite']] == [ident]
        assert set(exported['favourite_activity_ids']) == ({ident, oldest} if source == 'demo' else {ident})
    snapshot = sqlite3.connect(':memory:')
    try:
        snapshot.deserialize(client.get('/api/backup').content)
        assert snapshot.execute("SELECT source FROM records WHERE kind='favourite' AND id=? ORDER BY source", (ident,)).fetchall() == [('demo',), ('live',)]
    finally:
        snapshot.close()

    assert client.put(path + '?source=live', json={'favourite': False}).status_code == 200
    live = client.get('/api/dashboard?source=live').json()['activities']
    assert live[0]['name'] == 'Refreshed run' and live[0]['favourite'] is False
    assert client.get(f'/api/activities/{ident}?source=demo').json()['activity']['favourite'] is True
    assert client.put('/api/activities/missing/favourite', json={'favourite': True}).status_code == 404
    assert client.put(path, json={'favourite': 'true'}).status_code == 422

def test_demo_refresh_keeps_previous_race_readable(db, monkeypatch):
    demo.seed(date(2024, 3, 31))
    original = store.get('demo', 'official_race', 'demo-race-5k')
    normalize_activity = demo.normalize

    def observe_during_refresh(activity):
        assert store.get('demo', 'official_race', 'demo-race-5k') == original
        return normalize_activity(activity)

    monkeypatch.setattr(demo, 'normalize', observe_during_refresh)
    demo.seed(date(2024, 4, 1))
    assert store.get('demo', 'official_race', 'demo-race-5k')['race_date'] == '2024-03-18'
    assert store.setting('demo_date') == '2024-04-01'

def test_weekly_goal_distance_keeps_metres_outside_selected_window(client):
    today = client.get('/api/status').json()['today']
    store.put('live', 'activity', 1, normalize({
        'id': 1, 'type': 'running', 'start_time': today, 'distance_meters': 29996,
    }))
    data = client.get('/api/dashboard?source=live&timeframe=daily&end=2024-03-01').json()
    assert data['activities'] == []
    assert data['week_distance_date'] == today
    assert data['week_distance_km'] == 29.996

def test_profile_persists_and_validates_timezone(client):
    profile = client.get('/api/status').json()['profile']
    profile.update(first_name=' Sam ', garmin_model='Unknown model', height_cm=180, weight_kg=75, age=30, units='imperial')
    assert client.put('/api/profile', json=profile).status_code == 200
    saved = client.get('/api/status').json()['profile']
    assert saved['first_name'] == 'Sam' and saved['garmin_model'] == 'Unknown model'
    assert client.put('/api/profile', json={**profile, 'timezone': 'invalid/timezone'}).status_code == 422
    assert client.put('/api/profile', json={**profile, 'weight_kg': -1}).status_code == 422

def test_classification_and_detail_are_local(client):
    today = client.get('/api/status').json()['today']
    activity = normalize({'id': 42, 'type': 'cardio', 'name': 'Match', 'start_time': today+'T19:00:00', 'duration_seconds': 3600})
    store.put('live', 'activity', 42, activity)
    assert client.put('/api/activities/42/sport', json={'sport': 'football'}).status_code == 200
    assert client.get('/api/dashboard?source=live&sport=football').json()['summary']['sessions'] == 1
    assert client.get('/api/activities/42?source=live').json()['activity']['sport'] == 'football'
    assert store.get('live', 'activity', 42)['type'] == 'cardio'
    assert client.get('/api/activities/42?source=demo').status_code == 404

def test_exports_formula_safety_and_backup(client):
    store.put('live', 'activity', 1, normalize({'id': 1, 'name': '=HYPERLINK("malicious")', 'start_time': '2026-10-01', 'type': 'running'}))
    csv = client.get('/api/export?source=live').text
    assert "'=HYPERLINK" in csv
    json_data = client.get('/api/export?source=live&format=json').json()
    assert len(json_data['activities']) == 1
    result = client.get('/api/backup')
    assert result.content.startswith(b'SQLite format 3')
    database = sqlite3.connect(':memory:'); database.deserialize(result.content)
    assert database.execute("SELECT COUNT(*) FROM records WHERE source='live'").fetchone()[0] == 1
    database.close()

def test_local_security(client):
    assert client.post('/api/connection', headers={'Origin': 'https://unrelated.example'}).status_code == 403
    assert client.get('/api/status', headers={'Host': 'unrelated.example'}).status_code == 400
    assert client.get('/api/status').headers['cache-control'] == 'no-store'

def test_invalid_import_range(client):
    assert client.post('/api/sync', json={'start_date':'2026-10-03', 'end_date':'2026-10-02'}).status_code == 422
    assert client.post('/api/sync', json={'start_date':'2099-01-01'}).status_code == 422

def test_daily_calendar_periods_and_real_all_time(client):
    for ident, day in [(1,'2000-01-01'),(2,'2024-02-29'),(3,'2024-03-31')]:
        store.put('live','activity',ident,normalize({'id':ident,'type':'running','start_time':day,'distance_meters':5000,'duration_seconds':1800}))
    daily = client.get('/api/dashboard?source=live&timeframe=daily&end=2024-03-31').json()
    assert daily['start'] == daily['end'] == '2024-03-31'
    assert daily['summary']['sessions'] == 1
    monthly = client.get('/api/dashboard?source=live&timeframe=monthly&end=2024-03-31').json()
    assert monthly['start'] == '2024-03-01'
    biweekly = client.get('/api/dashboard?source=live&timeframe=biweekly&end=2024-03-31').json()
    assert biweekly['start'] == '2024-03-18'
    all_time = client.get('/api/dashboard?source=live&timeframe=all&end=2024-03-31').json()
    assert all_time['start'] == '2000-01-01'
    assert all_time['summary']['sessions'] == 3
    assert all(value is None for value in all_time['delta'].values())

def test_metric_statuses_are_live_only(client):
    store.set_setting('metric_statuses', {'get_running_tolerance': {'state':'unsupported','message':'This device does not support this metric.','checked_at':'2026-10-03T10:00:00Z'}})
    assert client.get('/api/dashboard?source=demo').json()['metric_statuses'] == {}
    assert client.get('/api/dashboard?source=live').json()['metric_statuses']['get_running_tolerance']['state'] == 'unsupported'

def test_brand_migration_preserves_existing_database(db, monkeypatch):
    old = db / 'stride.sqlite3'
    with sqlite3.connect(old) as connection:
        connection.execute('CREATE TABLE settings (key TEXT PRIMARY KEY, payload TEXT NOT NULL)')
        connection.execute('INSERT INTO settings VALUES (?,?)', ('profile','{"first_name":"Fixture"}'))
    monkeypatch.setattr(store,'DB_PATH',db/'nowhere.sqlite3')
    store.init()
    assert store.setting('profile')['first_name'] == 'Fixture'
    assert old.exists()

def test_all_history_default_and_explicit_opt_out(client, monkeypatch):
    from backend.app import sync
    async def fake_run(*args, **kwargs):
        sync.state['running'] = False
    monkeypatch.setattr(sync, 'run', fake_run)
    first = client.post('/api/sync', json={'include_health':False}).json()
    assert first['import_all'] is True and first['start'] == '1970-01-01'
    client.get('/api/status')
    limited = client.post('/api/sync', json={'import_all':False,'include_health':False}).json()
    assert limited['import_all'] is False
    assert (date.fromisoformat(limited['end'])-date.fromisoformat(limited['start'])).days == 27
    client.get('/api/status')
    store.set_setting('last_activity_end', first['end'])
    subsequent = client.post('/api/sync', json={'include_health':False}).json()
    assert subsequent['import_all'] is False
    client.get('/api/status')
    explicit = client.post('/api/sync', json={'import_all':True,'include_health':False}).json()
    assert explicit['import_all'] is True and explicit['start']=='1970-01-01'

def test_startup_sync_waits_for_full_history_and_uses_saved_window(db, monkeypatch):
    from fastapi.testclient import TestClient
    from backend.app import sync
    from backend.app.main import app

    calls = []

    async def record_sync(start, end, include_health, *, import_all):
        calls.append((start, end, include_health, import_all))
        sync.state['running'] = False

    monkeypatch.setattr(sync, 'run', record_sync)
    with TestClient(app, base_url='http://localhost') as client:
        prefs = client.get('/api/status').json()['sync_preferences']
        assert prefs == {'startup_enabled': False, 'startup_days': 7, 'include_health': True}
        assert client.put('/api/sync/preferences', json={'startup_days': 365}).status_code == 422
        prefs.update(startup_enabled=True, startup_days=30, include_health=False)
        assert client.put('/api/sync/preferences', json=prefs).json() == prefs
    store.set_setting('last_sync', 'previous partial sync')
    with TestClient(app, base_url='http://localhost') as client:
        assert client.get('/api/status').json()['sync_preferences'] == prefs
        assert not calls
    store.set_setting('full_history_complete', True)
    with TestClient(app, base_url='http://localhost') as client:
        end = date.fromisoformat(client.get('/api/status').json()['today'])
        assert calls == [(end - timedelta(days=29), end, False, False)]


def test_custom_measurements_persist_and_reject_unknown_units(client):
    profile = client.get('/api/status').json()['profile']
    profile.update(units='imperial', weight_unit='st', height_unit='in',
                   elevation_unit='ft', speed_unit='m/s', weight_kg=70, height_cm=175)
    assert client.put('/api/profile', json=profile).status_code == 200
    saved = client.get('/api/status').json()['profile']
    for key in ['units', 'weight_unit', 'height_unit', 'elevation_unit', 'speed_unit', 'weight_kg', 'height_cm']:
        assert saved[key] == profile[key]
    for key in ['weight_unit', 'height_unit', 'elevation_unit', 'speed_unit']:
        assert client.put('/api/profile', json={**profile, key: 'invalid-unit'}).status_code == 422


def test_timezone_picker_lists_supported_global_zones(client):
    zones = client.get('/api/timezones').json()
    assert zones == sorted(set(zones))
    for zone in ['UTC', 'Europe/Paris', 'Asia/Kolkata', 'Australia/Sydney', 'America/New_York', 'Pacific/Auckland', 'Africa/Nairobi']:
        assert zone in zones
        profile = client.get('/api/status').json()['profile']
        assert client.put('/api/profile', json={**profile, 'timezone': zone}).status_code == 200


def test_demo_export_does_not_include_personal_profile(client):
    profile = client.get('/api/status').json()['profile']
    client.put('/api/profile', json={**profile, 'first_name': 'Private fixture', 'weight_kg': 73, 'height_cm': 177})
    demo = client.get('/api/export?source=demo&format=json').json()
    assert demo['profile']['first_name'] == ''
    assert demo['profile']['weight_kg'] is None
    assert demo['profile']['height_cm'] is None
    assert client.get('/api/export?source=live&format=json').json()['profile']['first_name'] == 'Private fixture'
