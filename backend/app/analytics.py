"""Observed metrics, never guesses about watch model or unrecorded values."""
from datetime import date, timedelta
import math

def number(value):
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value >= 0 else None

def sport_of(activity):
    key = str(activity.get('type', '')).lower()
    if key in {'soccer', 'football', 'soccer_football'}:
        return 'football'
    if key in {'strength', 'strength_training', 'resistance_training'}:
        return 'strength'
    if 'running' in key or key in {'run', 'track_run', 'treadmill_run'}:
        return 'running'
    return 'other'

def normalize(raw):
    result = dict(raw)
    result['id'] = str(raw.get('id', raw.get('activityId', '')))
    name = raw.get('name') or raw.get('activityName')
    result['name'] = name if isinstance(name, str) else 'Untitled activity'
    timestamp = raw.get('start_time') or raw.get('start_time_local')
    result['start_time'] = timestamp if isinstance(timestamp, str) else ''
    for key in {'distance_meters', 'duration_seconds', 'avg_hr_bpm', 'max_hr_bpm', 'calories', 'elevation_gain_meters', 'avg_cadence', 'avg_power_watts', 'training_effect', 'anaerobic_training_effect', 'training_load', 'max_speed_mps', 'avg_stride_length_cm', 'avg_ground_contact_time_ms', 'avg_vertical_oscillation_cm'}:
        if key in result:
            result[key] = number(result[key])
    result['sport'] = sport_of(result)
    distance, duration = number(result.get('distance_meters')), number(result.get('duration_seconds'))
    result['pace_seconds_km'] = duration / (distance / 1000) if distance and duration else None
    return result

def mean(values):
    clean = [v for v in values if number(v) is not None]
    return round(sum(clean) / len(clean), 1) if clean else None

def summarize(activities):
    def total(key):
        values = [number(a.get(key)) for a in activities]
        valid = [v for v in values if v is not None]
        return round(sum(valid), 2) if valid else None
    # Pace only combines activities having both measured distance and duration.
    paired = [a for a in activities if number(a.get('distance_meters')) and number(a.get('duration_seconds'))]
    distance = sum(a['distance_meters'] for a in paired)
    duration = sum(a['duration_seconds'] for a in paired)
    hrs = [a for a in activities if number(a.get('avg_hr_bpm')) is not None and number(a.get('duration_seconds'))]
    return {'sessions': len(activities), 'distance_meters': total('distance_meters'), 'duration_seconds': total('duration_seconds'),
            'pace_seconds_km': round(duration / (distance / 1000), 1) if distance else None,
            'avg_hr_bpm': round(sum(a['avg_hr_bpm'] * a['duration_seconds'] for a in hrs) / sum(a['duration_seconds'] for a in hrs)) if hrs else None,
            'calories': total('calories'), 'elevation_gain_meters': total('elevation_gain_meters'),
            'training_load': total('training_load'), 'avg_cadence': mean([a.get('avg_cadence') for a in activities]),
            'avg_power_watts': mean([a.get('avg_power_watts') for a in activities]),
            'max_speed_mps': max([a['max_speed_mps'] for a in activities if number(a.get('max_speed_mps')) is not None], default=None)}

METRICS = {
 'avg_hr_bpm': ('Heart rate', 'bpm'), 'avg_cadence': ('Running cadence', 'recorded steps/min'),
 'avg_power_watts': ('Running power', 'W'), 'avg_stride_length_cm': ('Stride length', 'cm'),
 'avg_ground_contact_time_ms': ('Ground contact time', 'ms'), 'avg_vertical_oscillation_cm': ('Vertical oscillation', 'cm'),
 'training_effect': ('Aerobic training effect', '/ 5'), 'anaerobic_training_effect': ('Anaerobic training effect', '/ 5'),
 'training_load': ('Activity training load', ''), 'elevation_gain_meters': ('Elevation gain', 'm'),
 'max_speed_mps': ('Maximum speed', 'm/s'), 'recovery_hr_bpm': ('Recovery heart rate', 'bpm'),
}

def dashboard(activities, health, end: date, days: int, sport='all'):
    start = end - timedelta(days=days - 1)
    previous_start = start - timedelta(days=days)
    allowed = [a for a in activities if sport == 'all' or a['sport'] == sport]
    current = sorted([a for a in allowed if start.isoformat() <= a['start_time'][:10] <= end.isoformat()], key=lambda a: a['start_time'], reverse=True)
    previous = [a for a in allowed if previous_start.isoformat() <= a['start_time'][:10] < start.isoformat()]
    summary, prior = summarize(current), summarize(previous)
    delta = {}
    for key in ['distance_meters', 'duration_seconds', 'pace_seconds_km', 'sessions']:
        a, b = summary.get(key), prior.get(key)
        delta[key] = round((a - b) / b * 100, 1) if a is not None and b else None
    # Calendar-week buckets; boundary weeks reflect only the selected date range.
    buckets = {}
    for offset in range(days):
        d = start + timedelta(days=offset)
        monday = (d - timedelta(days=d.weekday())).isoformat()
        buckets.setdefault(monday, {'date': monday, 'running': 0, 'football': 0, 'other': 0, 'sessions': 0})
    for a in current:
        try:
            d = date.fromisoformat(a['start_time'][:10]); monday = (d - timedelta(days=d.weekday())).isoformat()
        except ValueError:
            continue
        buckets[monday][a['sport'] if a['sport'] in {'running', 'football'} else 'other'] += (number(a.get('distance_meters')) or 0) / 1000
        buckets[monday]['sessions'] += 1
    health_current = sorted([h for h in health if start.isoformat() <= h['date'] <= end.isoformat()], key=lambda h: h['date'])
    capabilities = [{'key': key, 'label': label, 'unit': unit,
        'state': 'available' if any(number(a.get(key)) is not None for a in allowed) else 'not_observed',
        'count': sum(number(a.get(key)) is not None for a in allowed)} for key, (label, unit) in METRICS.items()]
    runs = [a for a in current if a['sport'] == 'running']
    # Fastest whole sessions, not claims about fastest segments or official PRs.
    best = sorted([a for a in runs if a.get('pace_seconds_km')], key=lambda a: a['pace_seconds_km'])[:3]
    return {'start': start.isoformat(), 'end': end.isoformat(), 'summary': summary, 'previous': prior, 'delta': delta,
        'activities': current, 'series': list(buckets.values()), 'health': health_current, 'capabilities': capabilities,
        'fastest_sessions': best, 'running': summarize(runs), 'football': summarize([a for a in current if a['sport'] == 'football'])}
