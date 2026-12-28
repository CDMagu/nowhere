"""Deterministic illustrative dataset, regenerated against the user's current date."""
from datetime import date, datetime, timedelta, timezone
import json
import random
from . import store
from .races import normalize_prediction
from .analytics import normalize

def seed(today: date):
    if store.setting('demo_date') == today.isoformat() and store.setting('demo_version') == 4:
        return
    rows = []

    def add(kind, ident, payload):
        rows.append((kind, ident, json.dumps(payload, allow_nan=False)))

    rng = random.Random(170)
    for offset in range(180):
        day = today - timedelta(days=offset)
        health = {'date': day.isoformat(), 'resting_heart_rate_bpm': rng.randint(47, 54),
            'total_steps': rng.randint(6500, 17000), 'sleep_seconds': rng.randint(23000, 31000),
            'sleep_score': rng.randint(68, 95), 'avg_overnight_hrv': rng.randint(48, 72),
            'avg_stress_level': rng.randint(17, 38), 'body_battery_current': rng.randint(48, 88),
            'readiness_score': rng.randint(52, 94), 'weight_kg': round(74 + offset * .006 + rng.uniform(-.3, .3), 1),
            'deep_sleep_seconds': 4800, 'rem_sleep_seconds': 6500, 'avg_waking_respiration': round(rng.uniform(13, 16), 1),
            'avg_spo2_percent': rng.randint(96, 99)}
        add('health', day.isoformat(), health)
        if day.weekday() not in [0, 2, 4, 5, 6]:
            continue
        football = day.weekday() == 5
        distance = rng.uniform(4200, 6800) if football else (rng.uniform(11000, 16000) if day.weekday() == 6 else rng.uniform(4800, 9000))
        pace = rng.uniform(305, 370)
        duration = rng.randint(3300, 5400) if football else distance / 1000 * pace
        name = 'Saturday five-a-side' if football else {0: 'Easy miles', 2: 'Midweek tempo', 4: 'Park loop', 6: 'Sunday long run'}[day.weekday()]
        ident = f'demo-{day.isoformat()}'
        a = normalize({'id': ident, 'name': name, 'type': 'soccer' if football else 'running',
            'start_time': f'{day.isoformat()}T{18 if football else 7:02d}:30:00', 'distance_meters': round(distance),
            'duration_seconds': round(duration), 'avg_hr_bpm': rng.randint(148, 170) if football else rng.randint(128, 158),
            'max_hr_bpm': rng.randint(174, 191), 'calories': round(duration / 60 * 11),
            'elevation_gain_meters': rng.randint(20, 130), 'training_effect': round(rng.uniform(2.2, 4.1), 1),
            'anaerobic_training_effect': round(rng.uniform(1.4, 3.5) if football else rng.uniform(.2, 1.5), 1),
            'training_load': rng.randint(65, 175), 'max_speed_mps': round(rng.uniform(5.2, 7.1), 1)})
        if not football:
            a.update(avg_cadence=rng.randint(162, 178), avg_power_watts=rng.randint(220, 290), avg_stride_length_cm=104,
                avg_ground_contact_time_ms=251, avg_vertical_oscillation_cm=8.1)
        laps = []
        remaining = distance
        i = 1
        while remaining > 0:
            length = min(1000, remaining)
            laps.append({'lap_number': i, 'distance_meters': round(length), 'duration_seconds': round(duration * length / distance),
                'avg_hr_bpm': a['avg_hr_bpm'] + rng.randint(-5, 5)})
            remaining -= length; i += 1
        add('activity', ident, a)
        add('detail', ident, {'activity': a, 'laps': laps, 'zones': None})
    for week in range(8):
        day = today - timedelta(days=week * 7 + 1)
        ident = f'demo-strength-{day.isoformat()}'
        add('activity', ident, normalize({'id': ident, 'name': 'Full-body strength', 'type': 'strength_training',
            'start_time': f'{day.isoformat()}T18:30:00', 'duration_seconds': 2700}))
        rows_for_workout = []
        for index, (exercise, reps, seconds, load, load_kind, classification) in enumerate([
            ('SQUAT:BARBELL_BACK_SQUAT', 8, None, 25, 'added', 'warmup'),
            ('SQUAT:BARBELL_BACK_SQUAT', 5, None, 60 - week * 2.5, 'added', 'working'),
            ('BENCH_PRESS:BARBELL_BENCH_PRESS', 8, None, 45 - week * 2.5, 'added', 'working'),
            ('PULL_UP:PULL_UP', 8 - week // 2, None, 0, 'bodyweight', 'unclassified'),
            ('PLANK:PLANK', None, 60 - week * 5, 0, 'bodyweight', 'working'),
        ]):
            data = {'exercise': exercise, 'custom_name': '', 'reps': reps, 'seconds': seconds, 'load': load,
                    'load_kind': load_kind, 'load_basis': 'total', 'unit': 'kg', 'classification': classification,
                    'tags': ['barbell'] if load else [], 'excluded': False}
            rows_for_workout.append({'id': f'{ident}-{index}', 'anchor': None, 'data': data, 'recorded_weight_grams': load * 1000})
        add('strength_import', ident, {'status': 'imported', 'rows': rows_for_workout})
    add('devices', 'all', [{'device_name': 'Demo Garmin', 'manufacturer': 'Garmin', 'is_primary': True}])
    add('extra', 'get_training_status', {'vo2_max_precise': 49.2, 'training_status': 'PRODUCTIVE', 'acute_load': 415, 'note': 'Illustrative demo values'})
    add('extra', 'get_race_predictions', {'date': today.isoformat(), 'data': {'prediction_date': today.isoformat(), 'predictions': {'5K': {'time': '23:42'}, '10K': {'time': '49:18'}, 'half_marathon': {'time': '1:49:30'}, 'marathon': {'time': '3:58:12'}}}})
    captured_at = datetime.now(timezone.utc).isoformat()
    for week in range(17):
        day = today - timedelta(days=week * 7)
        snapshot = normalize_prediction({'prediction_date': day.isoformat(), 'predictions': {
            '5K': {'time_seconds': 1422 + week * 8}, '10K': {'time_seconds': 2958 + week * 18},
            'half_marathon': {'time_seconds': 6570 + week * 42}, 'marathon': {'time_seconds': 14292 + week * 90}}}, day.isoformat())
        add('race_prediction', snapshot['date'], {**snapshot, 'captured_at': captured_at})
    add('official_race', 'demo-race-5k', {'id': 'demo-race-5k', 'name': 'Illustrative park 5K',
        'race_date': (today - timedelta(days=14)).isoformat(), 'distance': '5k', 'time_seconds': 1475,
        'timing': 'chip', 'location': 'Demo location', 'notes': 'Synthetic race result', 'activity_id': None})
    add('race_goal', '5k', {'distance': '5k', 'time_seconds': 1380})
    # Readers can keep using the previous dataset until the replacement commits.
    with store.connect() as db:
        db.execute("DELETE FROM records WHERE source='demo' AND kind != 'favourite'")
        db.executemany("INSERT INTO records VALUES ('demo', ?, ?, ?)", rows)
        db.executemany('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload',
                       [('demo_version', json.dumps(4)), ('demo_date', json.dumps(today.isoformat()))])
