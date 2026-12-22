from datetime import date, timedelta
from backend.app import store
from backend.app.races import capture_prediction, normalize_prediction


def test_snapshots_keep_history_use_real_dates_and_skip_bad_values(db):
    payload = {'prediction_date': '2026-01-05', 'predictions': {'5K': {'time_seconds': 1500}, '10K': {'time': '52:00'}, 'half_marathon': {'time_seconds': float('nan')}}}
    capture_prediction(payload, '2026-01-10')
    capture_prediction({**payload, 'prediction_date': '2026-01-06'}, '2026-01-10')
    capture_prediction(payload, '2026-01-11')
    history = store.records('live', 'race_prediction')
    assert len(history) == 2
    assert history[0]['date'] == '2026-01-05'
    assert history[0]['times'] == {'5k': 1500, '10k': 3120, 'half': None, 'marathon': None}
    assert normalize_prediction({'predictions': {'5K': {'time': '20:00'}}}, '2026-01-10')['date_basis'] == 'observed'
    assert normalize_prediction({'predictions': {'5K': {'time_seconds': True}}}) is None


def test_race_crud_goals_comparisons_and_source_isolation(client):
    day = date.today().isoformat()
    capture_prediction({'prediction_date': day, 'predictions': {'5K': {'time_seconds': 1500}}}, day)
    result = {'name': '<script>synthetic</script>', 'race_date': day, 'distance': '5k', 'time_seconds': 1480, 'timing': 'chip', 'notes': '=synthetic-formula'}
    response = client.post('/api/races', json=result)
    assert response.status_code == 201
    ident = response.json()['id']
    races = client.get('/api/races?source=live').json()
    assert races['results'][0]['prediction']['times']['5k'] == 1500
    assert ident not in [r['id'] for r in client.get('/api/races?source=demo').json()['results']]
    assert client.put('/api/race-goals/5k', json={'time_seconds': 1400}).status_code == 200
    assert client.get('/api/races?source=live').json()['goals']['5k'] == 1400
    assert client.put(f'/api/races/{ident}', json={**result, 'time_seconds': 1470}).status_code == 200
    exported = client.get('/api/export?source=live&format=json').json()
    assert exported['official_races'][0]['time_seconds'] == 1470
    assert len(exported['race_predictions']) == 1
    assert client.delete(f'/api/races/{ident}').status_code == 204
    assert client.delete(f'/api/races/{ident}').status_code == 404


def test_no_invented_legacy_dates_and_no_future_comparison(client):
    day = date.today()
    earlier = (day - timedelta(days=2)).isoformat()
    payload = {'predictions': {'5K': {'time': '25:00'}}}
    store.put('live', 'extra', 'get_race_predictions', {'date': '2000-01-01', 'data': payload})
    data = client.get('/api/races?source=live').json()
    assert data['history'] == []
    assert data['latest']['date'] is None
    capture_prediction({**payload, 'prediction_date': day.isoformat()}, day.isoformat())
    client.post('/api/races', json={'name': 'Synthetic race', 'race_date': earlier, 'distance': '5k', 'time_seconds': 1500})
    assert client.get('/api/races?source=live').json()['results'][0]['prediction'] is None
    assert client.get(f'/api/races?source=live&end={earlier}').json()['history'] == []


def test_races_validate_dates_distances_times_and_links(client):
    result = {'name': 'Synthetic race', 'race_date': date.today().isoformat(), 'distance': '5k', 'time_seconds': 1500}
    for patch in [{'race_date': (date.today() + timedelta(days=1)).isoformat()}, {'distance': 'ultra'}, {'time_seconds': 0}, {'name': '   '}, {'activity_id': 'missing'}, {'name': 'x' * 161}]:
        assert client.post('/api/races', json={**result, **patch}).status_code == 422
    assert client.put('/api/race-goals/ultra', json={'time_seconds': 1000}).status_code == 422
    assert client.get('/api/races?source=live&start=2026-01-02&end=2026-01-01').status_code == 422
    store.put('live', 'activity', 'run', {'id': 'run', 'type': 'running', 'start_time': result['race_date'] + 'T08:00:00', 'duration_seconds': 1500})
    assert client.post('/api/races', json={**result, 'activity_id': 'run'}).status_code == 201


def test_planned_race_is_a_single_live_record_separate_from_results(client, monkeypatch):
    from backend.app import main
    day = date(2026, 3, 8)
    monkeypatch.setattr(main, 'today', lambda: day)
    path = '/api/planned-race'
    race = {'name': '  Spring race  ', 'race_date': '2026-03-08', 'distance': '10k'}
    assert client.get('/api/races?source=live').json()['planned_race'] is None
    for patch in [{'name': '   '}, {'distance': 'ultra'}, {'race_date': '2026-03-07'}]:
        assert client.put(path, json={**race, **patch}).status_code == 422
    assert client.put(path, json=race).json() == {**race, 'name': 'Spring race'}
    revised = {**race, 'name': 'Summer race', 'race_date': '2026-06-08', 'distance': 'half'}
    assert client.put(path, json=revised).json() == revised
    live = client.get('/api/races?source=live&end=2026-03-07').json()
    assert live['planned_race'] == revised and live['results'] == []
    assert client.get('/api/races?source=demo').json()['planned_race'] is None
    assert client.get('/api/export?source=live&format=json').json()['planned_race'] == revised
    assert client.get('/api/export?source=demo&format=json').json()['planned_race'] is None
    day = date(2026, 6, 9)
    assert client.get('/api/races?source=live').json()['planned_race'] == revised
    assert client.put(path, json={**revised, 'race_date': '2026-06-07'}).status_code == 422
    assert client.put(path, json={**revised, 'name': 'Corrected summer race'}).json()['race_date'] == revised['race_date']
    assert client.delete(path).status_code == 204
    assert client.put(path, json=revised).status_code == 422
    assert client.get('/api/races?source=live').json()['planned_race'] is None


def test_prediction_only_refresh_and_busy_connection(client, monkeypatch):
    from contextlib import asynccontextmanager
    from backend.app import main, sync
    calls = []
    class FakePredictions:
        async def call(self, name):
            calls.append(name)
            return {'predictions': {'5K': {'time_seconds': 1450}}}
    @asynccontextmanager
    async def adapter():
        yield FakePredictions()
    monkeypatch.setattr(main, 'adapter', adapter)
    response = client.post('/api/race-predictions/refresh')
    assert response.status_code == 200
    assert response.json()['date_basis'] == 'observed'
    assert calls == ['get_race_predictions']
    assert client.get('/api/races?source=live').json()['latest']['times']['5k'] == 1450
    sync.state['running'] = True
    assert client.post('/api/race-predictions/refresh').status_code == 409
    sync.state['running'] = False
