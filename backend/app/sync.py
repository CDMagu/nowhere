"""Resumable activity import and optional daily health collection."""
import asyncio
from datetime import date, datetime, timedelta, timezone
from . import store
from .races import capture_prediction
from zoneinfo import ZoneInfo
from .analytics import normalize, number
from .garmin import adapter, GarminError, NoData

state = {'running': False, 'phase': 'idle', 'imported': 0, 'completed': 0, 'total': 0, 'warnings': [], 'error': None, 'failures': 0}
task = None
operation_lock = asyncio.Lock()

def warn(label, reason):
    state['failures'] = state.get('failures', 0) + 1
    entry = f'{label}: {reason}'
    if entry not in state['warnings']:
        state['warnings'].append(entry)
    state['warnings'] = state['warnings'][-30:]

async def optional(client, name, args=None):
    try:
        value = await client.call(name, args)
        status = {'state': 'available' if value is not None else 'no_data', 'message': 'Recorded data returned.' if value is not None else 'No recorded data.', 'checked_at': datetime.now(timezone.utc).isoformat()}
    except NoData as exc:
        value = None
        status = {'state': exc.code, 'message': str(exc), 'checked_at': datetime.now(timezone.utc).isoformat()}
    except GarminError as exc:
        value = None
        warn(name, str(exc))
        if exc.code in {'rate_limited', 'authentication'}:
            statuses = store.setting('metric_statuses', {})
            statuses[name] = {'state': exc.code, 'message': str(exc), 'checked_at': datetime.now(timezone.utc).isoformat()}
            store.set_setting('metric_statuses', statuses)
            raise
        status = {'state': exc.code, 'message': str(exc), 'checked_at': datetime.now(timezone.utc).isoformat()}
    statuses = store.setting('metric_statuses', {})
    statuses[name] = status
    store.set_setting('metric_statuses', statuses)
    return value

async def run(start: date, end: date, include_health=True, import_all=False):
    state.update(running=True, phase='Connecting to Garmin', imported=0, completed=0, total=0, warnings=[], error=None, failures=0, health_start=None)
    try:
        local_today = datetime.now(ZoneInfo(store.setting('profile', {}).get('timezone', 'UTC'))).date()
        completes_history = import_all and start == date(1970, 1, 1) and end == local_today
        async with operation_lock, adapter() as client:
            state['phase'] = 'Importing activity history'
            # A full refresh starts at page zero so it also picks up edits made after a failed attempt.
            window = f'{start}:{end}'
            checkpoint = {} if import_all else store.setting('sync_checkpoint', {})
            page = checkpoint.get('page', 0) if checkpoint.get('window') == window else 0
            returned_ids = set()
            pages_read = 0
            while True:
                if pages_read >= 10000:
                    raise GarminError('Activity import exceeded the page limit. Import a smaller date range.')
                pages_read += 1
                response = await client.call('get_activities_by_date', {'start_date': start.isoformat(), 'end_date': end.isoformat(), 'page': page, 'page_size': 100})
                if not isinstance(response, dict) or not isinstance(response.get('activities'), list):
                    raise GarminError('Unexpected activity response. Your MCP version may be incompatible.')
                if len(response['activities']) > 200:
                    raise GarminError('Garmin returned an oversized activity page.')
                for raw in response['activities']:
                    if not isinstance(raw, dict):
                        warn('Activity', 'Skipped an invalid activity record.'); continue
                    a = normalize(raw)
                    try:
                        recorded_date = date.fromisoformat(a['start_time'][:10])
                    except ValueError:
                        warn('Activity', 'Skipped a record with an invalid date.'); continue
                    if not start <= recorded_date <= end:
                        warn('Activity', 'Skipped a record outside the requested dates.'); continue
                    if not a['id'] or not a['start_time']:
                        warn('Activity', 'Skipped a record without an ID or date.'); continue
                    existing = store.get('live', 'activity', a['id']) or {}
                    store.put('live', 'activity', a['id'], normalize({**existing, **raw}))
                    if import_all:
                        returned_ids.add(a['id'])
                    state['imported'] += 1
                if not response.get('has_more'):
                    if not import_all:
                        store.set_setting('sync_checkpoint', {})
                    break
                next_page = response.get('next_page', page + 1)
                if not isinstance(next_page, int) or next_page <= page:
                    raise GarminError('Invalid pagination returned by Garmin MCP.')
                page = next_page
                if not import_all:
                    store.set_setting('sync_checkpoint', {'window': window, 'page': page})
                await asyncio.sleep(.2)
            # Enrich relevant activities. Refresh the last week to catch Connect edits.
            selected = [a for a in store.records('live', 'activity') if a['sport'] in {'running', 'football'} and start.isoformat() <= a['start_time'][:10] <= end.isoformat()]
            if import_all:
                pending = [a for a in selected if a['id'] in returned_ids]
            else:
                pending = [a for a in selected if not store.get('live', 'detail', a['id']) or a['start_time'][:10] >= (end - timedelta(days=7)).isoformat()]
            state.update(phase='Loading running and football details', total=len(pending), completed=0)
            for a in pending:
                details = await optional(client, 'get_activity', {'activity_id': a['id']})
                if isinstance(details, dict) and details.get('id'):
                    enriched = normalize({**a, **details})
                    store.put('live', 'activity', a['id'], enriched)
                    cached = store.get('live', 'detail', a['id']) or {}
                    if import_all and 'laps' in cached:
                        splits = await optional(client, 'get_activity_splits', {'activity_id': a['id']})
                        if isinstance(splits, dict):
                            cached['laps'] = splits.get('laps', [])
                    if import_all and 'zones' in cached:
                        zones = await optional(client, 'get_activity_hr_in_timezones', {'activity_id': a['id']})
                        if zones is not None:
                            cached['zones'] = zones
                    store.put('live', 'detail', a['id'], {**cached, 'activity': enriched})
                state['completed'] += 1
                await asyncio.sleep(.2)
            history_ok = state['failures'] == 0
            devices = await optional(client, 'get_devices')
            if isinstance(devices, list):
                store.put('live', 'devices', 'all', devices)
            profile = await optional(client, 'get_full_name')
            if isinstance(profile, dict):
                store.put('live', 'extra', 'profile', profile)
            state['phase'] = 'Loading training metrics'
            for name, args in [('get_training_status', {'date': end.isoformat()}), ('get_lactate_threshold', {}),
                               ('get_personal_record', {}), ('get_race_predictions', {}), ('get_heart_rate_zones', {'sport': 'running'}),
                               ('get_training_load_balance', {'date': end.isoformat()}),
                               ('get_recovery_time_remaining', {'date': end.isoformat()}),
                               ('get_fitnessage_data', {'date': end.isoformat()}),
                               ('get_endurance_score', {'start_date': end.isoformat(), 'end_date': end.isoformat()}),
                               ('get_hill_score', {'start_date': end.isoformat(), 'end_date': end.isoformat()}),
                               ('get_running_tolerance', {'date': end.isoformat()})]:
                value = await optional(client, name, args)
                if value is not None:
                    store.put('live', 'extra', name, {'date': end.isoformat(), 'data': value})
                    if name == 'get_race_predictions':
                        local_date = datetime.now(ZoneInfo(store.setting('profile', {}).get('timezone', 'UTC'))).date().isoformat()
                        capture_prediction(value, local_date)
            if include_health:
                before_health = state['failures']
                if import_all:
                    # MCP exposes daily health by date, without a history-discovery API.
                    # Use the earliest observed history rather than querying empty decades.
                    observed = [a['start_time'][:10] for a in store.records('live', 'activity') if a.get('start_time')]
                    observed += [h['date'] for h in store.records('live', 'health') if h.get('date')]
                    observed = [d for d in observed if start.isoformat() <= d <= end.isoformat()]
                    start = date.fromisoformat(min(observed)) if observed else end - timedelta(days=27)
                    state['health_start'] = start.isoformat()
                count = (end - start).days + 1
                state.update(phase='Loading daily health and recovery', total=count, completed=0)
                for offset in range(count):
                    d = (start + timedelta(days=offset)).isoformat()
                    old = store.get('live', 'health', d)
                    if not import_all and old and old.get('_complete') and d < (end - timedelta(days=7)).isoformat():
                        state['completed'] += 1; continue
                    h = dict(old or {'date': d})
                    before_failures = state.get('failures', 0)
                    for name in ['get_stats', 'get_sleep_summary', 'get_hrv_data', 'get_training_readiness', 'get_respiration_summary', 'get_spo2_data']:
                        value = await optional(client, name, {'date': d})
                        if isinstance(value, dict):
                            h.update(value)
                            if name == 'get_hrv_data' and number(value.get('avg_overnight_hrv')) is None:
                                if number(value.get('last_night_avg_hrv_ms')) is not None:
                                    h['avg_overnight_hrv'] = value['last_night_avg_hrv_ms']
                        elif name == 'get_training_readiness' and isinstance(value, list) and value:
                            h['readiness_score'] = value[-1].get('score')
                            h['recovery_time_hours'] = value[-1].get('recovery_time_hours')
                    h['date'] = d
                    if number(h.get('avg_overnight_hrv')) is None:
                        h['avg_overnight_hrv'] = h.get('last_night_avg_hrv_ms')
                    h['_complete'] = state.get('failures', 0) == before_failures
                    store.put('live', 'health', d, h)
                    state['completed'] += 1
                    await asyncio.sleep(.2)
                body = await optional(client, 'get_body_composition', {'start_date': start.isoformat(), 'end_date': end.isoformat()})
                if body is not None:
                    store.put('live', 'extra', 'get_body_composition', {'date': end.isoformat(), 'data': body})
                    if isinstance(body, dict):
                        for reading in body.get('dateWeightList', []) or []:
                            d = str(reading.get('calendarDate', ''))[:10]
                            weight = number(reading.get('weight'))
                            if d and weight is not None:
                                h = store.get('live', 'health', d) or {'date': d}
                                h['weight_kg'] = weight / 1000  # Garmin's body endpoint returns grams.
                                store.put('live', 'health', d, h)
                history_ok = history_ok and state['failures'] == before_health
            now = datetime.now(timezone.utc).isoformat()
            store.set_setting('last_sync', now)
            store.set_setting('last_activity_end', max(end.isoformat(), store.setting('last_activity_end', end.isoformat())))
            if completes_history and history_ok:
                store.set_setting('full_history_complete', True)
            state['phase'] = 'Completed with warnings' if state['warnings'] else 'Up to date'
    except asyncio.CancelledError:
        state['phase'] = 'Interrupted; cached records are preserved'
        raise
    except Exception as exc:
        state.update(error=str(exc) if isinstance(exc, GarminError) else 'Sync failed. Cached data is preserved; retry from Settings.', phase='Sync failed')
    finally:
        state['running'] = False
        store.set_setting('sync_state', state)

async def detail(ident):
    cached = store.get('live', 'detail', ident) or {'activity': store.get('live', 'activity', ident)}
    if 'laps' in cached:
        return cached
    async with operation_lock, adapter() as client:
        value = await optional(client, 'get_activity', {'activity_id': ident})
        if isinstance(value, dict) and value.get('id'):
            cached['activity'] = normalize({**cached['activity'], **value})
            store.put('live', 'activity', ident, cached['activity'])
        splits = await optional(client, 'get_activity_splits', {'activity_id': ident})
        zones = await optional(client, 'get_activity_hr_in_timezones', {'activity_id': ident})
    if isinstance(splits, dict):
        cached['laps'] = splits.get('laps', [])
    if zones is not None:
        cached['zones'] = zones
    store.put('live', 'detail', ident, cached)
    return cached
