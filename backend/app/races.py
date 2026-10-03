"""Race predictions are observations, never reconstructed historical estimates."""
import math
from datetime import date, datetime, timezone
from . import store

DISTANCES = {'5k': 5000, '10k': 10000, 'half': 21097.5, 'marathon': 42195}
ALIASES = {'5k': '5K', '10k': '10K', 'half': 'half_marathon', 'marathon': 'marathon'}


def seconds(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, str) and ':' in value:
        parts = value.split(':')
        if len(parts) not in (2, 3) or not all(p.isdigit() for p in parts) or any(int(p) >= 60 for p in parts[1:]):
            return None
        value = sum(int(p) * 60 ** i for i, p in enumerate(reversed(parts)))
    try:
        value = float(value)
        return round(value) if math.isfinite(value) and 60 <= value <= 172800 else None
    except (TypeError, ValueError, OverflowError):
        return None


def normalize_prediction(payload, observed_date=None):
    if not isinstance(payload, dict):
        return None
    payload = payload.get('data', payload)
    if not isinstance(payload, dict):
        return None
    values = payload.get('predictions', {})
    if not isinstance(values, dict):
        return None
    parsed = {}
    for key, upstream in ALIASES.items():
        item = values.get(upstream, {})
        parsed[key] = (seconds(item.get('time_seconds')) or seconds(item.get('time'))) if isinstance(item, dict) else seconds(item)
    if not any(parsed.values()):
        return None
    reported = payload.get('prediction_date')
    try:
        reported = date.fromisoformat(reported).isoformat()
        if reported < '1970-01-01' or (observed_date and reported > observed_date):
            reported = None
    except (TypeError, ValueError):
        reported = None
    return {'date': reported or observed_date, 'date_basis': 'garmin' if reported else 'observed' if observed_date else 'unknown',
            'times': parsed}


def capture_prediction(payload, observed_date, source='live'):
    snapshot = normalize_prediction(payload, observed_date)
    if snapshot:
        snapshot['captured_at'] = datetime.now(timezone.utc).isoformat()
        store.put(source, 'race_prediction', snapshot['date'], snapshot)
    return snapshot


def prediction_history(source):
    history = {p['date']: p for p in store.records(source, 'race_prediction') if p.get('date') and isinstance(p.get('times'), dict)}
    # Older installations retained only one result; use its Garmin date, never the old sync-range end date.
    legacy = normalize_prediction(store.get(source, 'extra', 'get_race_predictions'))
    if legacy and legacy['date']:
        history.setdefault(legacy['date'], legacy)
    return sorted(history.values(), key=lambda p: p['date']), legacy
