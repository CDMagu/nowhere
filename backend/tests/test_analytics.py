from datetime import date
from backend.app.analytics import normalize, summarize, dashboard, sport_of

def test_missing_values_are_not_zero_or_included_in_pace():
    a = normalize({'id': 1, 'type': 'running', 'distance_meters': 5000, 'duration_seconds': 1500})
    b = normalize({'id': 2, 'type': 'running', 'duration_seconds': 1200})
    c = normalize({'id': 3, 'type': 'running', 'distance_meters': 2000})
    totals = summarize([a, b, c])
    assert totals['pace_seconds_km'] == 300
    assert totals['distance_meters'] == 7000
    assert totals['avg_hr_bpm'] is None
    assert totals['avg_power_watts'] is None
    assert summarize([])['distance_meters'] is None
    assert summarize([{'distance_meters': 0}])['distance_meters'] == 0

def test_weighted_heart_rate():
    assert summarize([{'avg_hr_bpm': 100, 'duration_seconds': 60}, {'avg_hr_bpm': 160, 'duration_seconds': 120}])['avg_hr_bpm'] == 140

def test_date_boundaries_and_previous_period():
    acts = [normalize({'id': i, 'type': 'trail_running', 'start_time': f'2026-10-{day:02d}T07:00:00', 'distance_meters': 5000, 'duration_seconds': 1800}) for i, day in enumerate([1, 7, 8, 14, 15])]
    d = dashboard(acts, [], date(2026, 10, 14), 7, 'running')
    assert d['start'] == '2026-10-08'
    assert d['summary']['sessions'] == 2
    assert d['previous']['sessions'] == 2
    assert sum(s['running'] for s in d['series']) == 10
    assert len(d['activities']) == 2
    assert next(c for c in d['capabilities'] if c['key'] == 'avg_power_watts')['state'] == 'not_observed'

def test_sport_detection_does_not_guess_from_name():
    assert sport_of({'type': 'soccer'}) == 'football'
    assert sport_of({'type': 'american_football'}) == 'other'
    assert sport_of({'type': 'cardio', 'name': 'Football match'}) == 'other'
    assert sport_of({'type': 'treadmill_running'}) == 'running'
