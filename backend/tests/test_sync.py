import asyncio
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from backend.app import store, sync
from backend.app.garmin import NoData, GarminError

class Fake:
    def __init__(self, fail=False):
        self.fail = fail; self.pages = []
    async def call(self, name, args=None):
        args = args or {}
        if name == 'get_activities_by_date':
            self.pages.append(args['page'])
            if args['page'] == 0:
                return {'activities': [{'id': 1, 'name': 'Run', 'type': 'running', 'start_time': '2026-10-01', 'distance_meters': 5000, 'duration_seconds': 1500}], 'has_more': True, 'next_page': 1}
            if self.fail:
                raise GarminError('Transient failure')
            return {'activities': [], 'has_more': False}
        if name == 'get_activity':
            return {'id': 1, 'avg_cadence': 170, 'avg_power_watts': 240}
        if name == 'get_devices':
            return [{'device_name': 'Unknown Garmin'}]
        if name == 'get_stats':
            return {'total_steps': 10000, 'resting_heart_rate_bpm': 50}
        if name == 'get_sleep_summary':
            return {'sleep_seconds': 27000}
        if name == 'get_hrv_data':
            return {'last_night_avg_hrv_ms': 60}
        if name == 'get_training_readiness':
            return [{'score': 75, 'recovery_time_hours': 8}]
        if name == 'get_body_composition':
            return {'dateWeightList': [{'calendarDate': '2026-10-01', 'weight': 75000}]}
        raise NoData('Not recorded')

def install(monkeypatch, fake):
    @asynccontextmanager
    async def adapter():
        yield fake
    async def sleep(_): pass
    monkeypatch.setattr(sync, 'adapter', adapter)
    monkeypatch.setattr(sync.asyncio, 'sleep', sleep)

def test_resume_pagination_preserves_records_and_enriches(db, monkeypatch):
    first = Fake(fail=True); install(monkeypatch, first)
    asyncio.run(sync.run(date(2026, 10, 1), date(2026, 10, 1), include_health=False))
    assert sync.state['error'] == 'Transient failure'
    assert store.get('live', 'activity', 1)['distance_meters'] == 5000
    assert store.setting('sync_checkpoint')['page'] == 1
    second = Fake(); install(monkeypatch, second)
    asyncio.run(sync.run(date(2026, 10, 1), date(2026, 10, 1), include_health=True))
    assert second.pages == [1]
    assert not sync.state['running'] and not sync.state['error']
    assert store.get('live', 'activity', 1)['avg_power_watts'] == 240
    h = store.get('live', 'health', '2026-10-01')
    assert h['avg_overnight_hrv'] == 60 and h['readiness_score'] == 75 and h['weight_kg'] == 75
    assert store.setting('last_sync')
    assert store.setting('sync_checkpoint') == {}
    assert len(store.records('live', 'activity')) == 1

def test_all_history_discovers_health_start_from_imported_records(db, monkeypatch):
    class History(Fake):
        def __init__(self):
            super().__init__()
            self.health_dates = []
        async def call(self, name, args=None):
            if name == 'get_stats': self.health_dates.append(args['date'])
            return await super().call(name, args)
    fake = History(); install(monkeypatch, fake)
    asyncio.run(sync.run(date(1970,1,1), date(2026,10,3), import_all=True))
    assert fake.pages == [0,1]
    assert fake.health_dates == ['2026-10-01','2026-10-02','2026-10-03']
    assert sync.state['health_start'] == '2026-10-01'
    assert sync.state['error'] is None


def test_sync_captures_prediction_observation_not_historical_import_end(db, monkeypatch):
    from zoneinfo import ZoneInfo
    from datetime import datetime
    class Predictions(Fake):
        async def call(self, name, args=None):
            if name == 'get_race_predictions':
                return {'predictions': {'5K': {'time_seconds': 1500}}}
            return await super().call(name, args)
    install(monkeypatch, Predictions())
    asyncio.run(sync.run(date(2026, 10, 1), date(2026, 10, 1), include_health=False))
    snapshot = store.records('live', 'race_prediction')[0]
    assert snapshot['date'] == datetime.now(ZoneInfo('UTC')).date().isoformat()
    assert snapshot['date_basis'] == 'observed'
    assert snapshot['times']['5k'] == 1500


def test_full_history_retry_refreshes_cached_activity_and_health(db, monkeypatch):
    end = datetime.now(timezone.utc).date()
    day = (end - timedelta(days=8)).isoformat()
    store.put('live', 'detail', '1', {'activity': {'id': '1', 'avg_cadence': 150}})
    store.put('live', 'health', day, {'date': day, '_complete': True, 'total_steps': 5000})
    store.put('live', 'activity', '2', {'id': '2', 'sport': 'running', 'start_time': day})

    class History(Fake):
        async def call(self, name, args=None):
            if name == 'get_activities_by_date':
                return {'activities': [{'id': 1, 'type': 'running', 'start_time': day}]}
            if name == 'get_stats' and self.fail:
                raise GarminError('Temporary health failure')
            return await super().call(name, args)

    install(monkeypatch, History(fail=True))
    asyncio.run(sync.run(date(1970, 1, 1), end, import_all=True))
    assert not store.setting('full_history_complete')

    install(monkeypatch, History())
    asyncio.run(sync.run(date(1970, 1, 1), end, import_all=True))
    assert store.setting('full_history_complete')
    store.put('live', 'detail', '1', {'activity': {'id': '1', 'avg_cadence': 155}})
    store.put('live', 'health', day, {'date': day, '_complete': True, 'total_steps': 6000})
    asyncio.run(sync.run(date(1970, 1, 1), end, import_all=True))
    assert store.get('live', 'detail', '1')['activity']['avg_cadence'] == 170
    assert store.get('live', 'health', day)['total_steps'] == 10000
    assert {activity['id'] for activity in store.records('live', 'activity')} == {'1', '2'}
