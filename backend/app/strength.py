"""Strength import, editable sets and exercise attribution."""
import asyncio
from collections import Counter
from datetime import date
from hashlib import sha256
import json
from typing import Literal
from uuid import uuid4

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator

from . import store, sync
from .analytics import normalize, number
from .garmin import GarminError, NoData, adapter
from .strength_catalog import (
    BUILTIN, BUILTIN_VERSION, CATALOG_URL, REGIONS, catalogue_entries,
    catalogue_snapshot, exercise_key, exercise_label,
)

router = APIRouter(prefix='/api/strength')
Source = Literal['live', 'demo']
Classification = Literal['working', 'warmup', 'unclassified']
LoadKind = Literal['unknown', 'bodyweight', 'added', 'assistance']
LoadBasis = Literal['unspecified', 'total', 'per_hand']
LOAD_FIELDS = ('load', 'unit', 'load_kind', 'load_basis')


class SetInput(BaseModel):
    exercise: str | None = Field(default=None, max_length=245)
    custom_name: str = Field(default='', max_length=120)
    reps: int | None = Field(default=None, ge=0, le=10000)
    seconds: float | None = Field(default=None, ge=0, le=86400, allow_inf_nan=False)
    load: float | None = Field(default=None, ge=0, le=5000, allow_inf_nan=False)
    unit: Literal['kg', 'lb'] = 'kg'
    load_kind: LoadKind = 'unknown'
    load_basis: LoadBasis = 'unspecified'
    classification: Classification = 'unclassified'
    tags: list[str] = Field(default_factory=list, max_length=20)
    excluded: bool = False
    expected_revision: str | None = Field(default=None, min_length=64, max_length=64)

    @field_validator('custom_name')
    @classmethod
    def clean_name(cls, value):
        return ' '.join(value.split())

    @field_validator('tags')
    @classmethod
    def clean_tags(cls, values):
        tags = sorted({' '.join(tag.split()).casefold() for tag in values} - {''})
        if any(len(tag) > 40 for tag in tags):
            raise ValueError('Use 40 characters or fewer for each tag.')
        return tags

    @model_validator(mode='after')
    def valid_exercise_and_load(self):
        if self.exercise and self.custom_name:
            raise ValueError('Choose an exercise or enter a custom exercise name.')
        if self.load_kind == 'bodyweight' and self.load:
            raise ValueError('Use added weight or assistance for an external load.')
        return self


class TagUpdate(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=1000)
    classification: Classification | None = None
    tags: list[str] | None = Field(default=None, max_length=20)

    @field_validator('tags')
    @classmethod
    def clean_tags(cls, value):
        return SetInput.clean_tags(value) if value is not None else None


class MuscleMapping(BaseModel):
    primary: list[str] = Field(max_length=len(REGIONS))
    secondary: list[str] = Field(max_length=len(REGIONS))

    @model_validator(mode='after')
    def valid_regions(self):
        values = self.primary + self.secondary
        if len(set(values)) != len(values) or any(region not in REGIONS for region in values):
            raise ValueError('Choose a single role for each listed region.')
        return self


def strength_activities(source):
    overrides = store.setting('sport_overrides', {}) if source == 'live' else {}
    activities = [normalize(a) for a in store.records(source, 'activity')]
    return [a for a in activities if overrides.get(a['id'], a['sport']) == 'strength']


def require_workout(source, ident):
    activity = store.get(source, 'activity', ident)
    if activity:
        activity = normalize(activity)
        overrides = store.setting('sport_overrides', {}) if source == 'live' else {}
        if overrides.get(ident, activity['sport']) == 'strength':
            return activity
    raise HTTPException(404, 'Strength workout not found.')


def catalogue(source):
    snapshot = store.get(source, 'strength_catalogue', 'current') or {}
    return (snapshot.get('entries', {}), snapshot.get('builtin', BUILTIN),
            snapshot.get('version'), snapshot.get('builtin_version', BUILTIN_VERSION))


def read_records(source, kind):
    return {row['name']: row['payload'] for row in store.named_records(source, kind)}


def effective_mapping(key, overrides, garmin, builtin):
    if key in overrides:
        return {**overrides[key], 'source': 'user', 'reference': None, 'reviewed': False}
    for reference in (garmin, builtin):
        mapping = reference.get(key)
        if mapping and (mapping['primary'] or mapping['secondary']):
            return mapping
    return {'primary': [], 'secondary': [], 'source': 'unclassified', 'reference': None, 'reviewed': False}


def named_set(raw):
    candidates = raw.get('exercises', [])
    if isinstance(candidates, dict):
        candidates = [candidates]
    if not isinstance(candidates, list):
        return None
    choices = []
    for exercise in candidates:
        if isinstance(exercise, dict):
            key = exercise_key(exercise.get('category'), exercise.get('name') or exercise.get('exerciseName'))
            probability = number(exercise.get('probability'))
            if key and probability != 0:
                choices.append((probability or 0, key))
    if not choices:
        return None
    score = max(score for score, _ in choices)
    keys = {key for probability, key in choices if probability == score}
    return next(iter(keys)) if len(keys) == 1 else None


def parse_sets(payload):
    """Garmin's exerciseSets response keeps active and rest entries in the same list."""
    rows = payload.get('exerciseSets') if isinstance(payload, dict) else payload
    if isinstance(rows, dict):
        rows = [rows]
    if not isinstance(rows, list) or len(rows) > 1000:
        raise ValueError('Unexpected Garmin strength set response.')
    parsed = []
    for raw in rows:
        if not isinstance(raw, dict):
            raise ValueError('Unexpected Garmin strength set response.')
        kind = raw.get('setType')
        if kind not in {'ACTIVE', 'REST'}:
            raise ValueError('Unexpected Garmin strength set type.')
        if kind == 'REST':
            continue
        key = named_set(raw)
        grams = number(raw.get('weight'))
        reps = number(raw.get('repetitionCount'))
        recorded = {
            'exercise': key, 'custom_name': '', 'reps': int(reps) if reps is not None and reps % 1 == 0 else None,
            'seconds': number(raw.get('duration')), 'load': grams / 1000 if grams is not None else None,
            'unit': 'kg', 'load_kind': 'added' if grams else 'bodyweight' if grams == 0 else 'unknown',
            'load_basis': 'unspecified', 'classification': 'unclassified', 'tags': [], 'excluded': False,
        }
        start = raw.get('startTime')
        parsed.append({'anchor': start if isinstance(start, str) and start else None,
                       'data': recorded, 'recorded_weight_grams': grams})
    return parsed


def fingerprint(row):
    return json.dumps(row['data'], sort_keys=True)


def reconcile(previous, incoming):
    """Match unique source timestamps first, then unique untimed identical sets."""
    if [{k: v for k, v in row.items() if k != 'id'} for row in previous] == incoming:
        return previous
    old_positions = {}
    old_fingerprints = Counter()
    for row in previous:
        signature = fingerprint(row)
        old_fingerprints[signature] += 1
        old_positions.setdefault(signature, set()).add(row['anchor'])
    new_fingerprints = Counter(fingerprint(row) for row in incoming)
    old_anchors = Counter(row['anchor'] for row in previous)
    new_anchors = Counter(row['anchor'] for row in incoming)
    dated = {row['anchor']: row for row in previous if row['anchor'] and old_anchors[row['anchor']] == 1}
    previous_variants = Counter(row['data']['exercise'] for row in previous)
    incoming_variants = Counter(row['data']['exercise'] for row in incoming)
    changed_variants = Counter(
        row['data']['exercise'] for row in incoming
        if row['anchor'] not in dated or dated[row['anchor']]['data'] != row['data']
    )
    untimed = Counter(fingerprint(row) for row in previous if not row['anchor'])
    incoming_untimed = Counter(fingerprint(row) for row in incoming if not row['anchor'])
    matches = {fingerprint(row): row['id'] for row in previous
               if not row['anchor'] and untimed[fingerprint(row)] == 1}
    for row in incoming:
        anchor = row['anchor']
        match = dated.get(anchor) if anchor and new_anchors[anchor] == 1 else None
        signature = fingerprint(row)
        positions = old_positions.get(signature, set())
        # A changed variant or an identical row moved to a different timestamp
        # means the anchor may have been reassigned during a reorder.
        previous_exercise = match['data']['exercise'] if match else None
        incoming_exercise = row['data']['exercise']
        variant_changed = previous_exercise != incoming_exercise
        # Multiple changed rows of a repeated exercise could have swapped start
        # times. Preserve exact matches and surface any attached edits for review.
        repeated_changes = (
            previous_variants[incoming_exercise] > 1
            and (changed_variants[incoming_exercise] > 1
                 or incoming_variants[incoming_exercise] != previous_variants[incoming_exercise])
            and match and match['data'] != row['data']
        )
        # Identical efforts cannot establish which physical set survived an
        # insertion or removal, even if Garmin reused an exact timestamp.
        old_count, new_count = old_fingerprints[signature], new_fingerprints[signature]
        identical_count_changed = max(old_count, new_count) > 1 and old_count != new_count
        ident = (match['id'] if match and not variant_changed and not repeated_changes and not identical_count_changed
                 and (not positions or anchor in positions) else None)
        if not anchor and incoming_untimed[signature] == 1 and not identical_count_changed:
            ident = matches.get(signature)
        row['id'] = ident or uuid4().hex
    return incoming


def change_records(db, source, kind, ident, payload):
    db.execute('''INSERT INTO records VALUES (?, ?, ?, ?)
        ON CONFLICT(source, kind, id) DO UPDATE SET payload=excluded.payload''',
        (source, kind, ident, json.dumps(payload, allow_nan=False)))


def get_record(db, source, kind, ident):
    row = db.execute('SELECT payload FROM records WHERE source=? AND kind=? AND id=?',
                     (source, kind, ident)).fetchone()
    return json.loads(row['payload']) if row else {}


def pin_library(db):
    if not get_record(db, 'live', 'strength_catalogue', 'current'):
        change_records(db, 'live', 'strength_catalogue', 'current',
                       {'builtin': BUILTIN, 'builtin_version': BUILTIN_VERSION})


def save_import(ident, status, rows=None, message=None):
    with store.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        pin_library(db)
        previous = get_record(db, 'live', 'strength_import', ident).get('rows', [])
        effective = reconcile(previous, rows) if rows is not None else previous
        if effective is not previous:
            edits = get_record(db, 'live', 'strength_edits', ident)
            for row in effective:
                if row['id'] in edits:
                    edits[row['id']]['base'] = row['data']
            if edits:
                change_records(db, 'live', 'strength_edits', ident, edits)
        change_records(db, 'live', 'strength_import', ident,
                       {'status': status, 'rows': effective, 'message': message})


def load_kg(data):
    value = data['load']
    return value * .45359237 if value is not None and data['unit'] == 'lb' else value


def overlap_signature(data):
    return json.dumps([data['exercise'], data['reps'], data['seconds'], load_kg(data),
                       data['load_kind'], data['load_basis']])


def imported_set_values(rows, edits):
    return {row['id']: {**row['data'], **edits.get(row['id'], {}).get('changes', {})} for row in rows}


def overlap_snapshot(rows, edits):
    return {ident: overlap_signature(data) for ident, data in imported_set_values(rows, edits).items()}


def may_overlap(local, imported):
    if not local['exercise'] or local['exercise'] != imported['exercise']:
        return False
    kinds = {local.get('load_kind', 'unknown'), imported.get('load_kind', 'unknown')}
    if len(kinds) > 1 and 'unknown' not in kinds:
        return False
    a, b = load_kg(local), load_kg(imported)
    bases = {local.get('load_basis', 'unspecified'), imported.get('load_basis', 'unspecified')}
    if bases == {'per_hand', 'total'}:
        # The standard dumbbell bench press uses two dumbbells. Keep other
        # variants distinct when their load bases cannot be converted safely.
        if local['exercise'] != 'BENCH_PRESS:DUMBBELL_BENCH_PRESS' or a is None or b is None:
            return False
        if local['load_basis'] == 'per_hand':
            a *= 2
        else:
            b *= 2
    # Manual sets often omit duration or weight. Use shared reps or duration as
    # evidence, and compare duration only when reps are unavailable on both sides.
    if local['reps'] and imported['reps']:
        compatible = local['reps'] == imported['reps']
    else:
        local_time, imported_time = local['seconds'], imported['seconds']
        compatible = local_time is not None and imported_time is not None and abs(local_time - imported_time) <= 2
    return compatible and (a is None or b is None or abs(a - b) <= .25)


def workout_sets(imported, edits):
    source_rows = {row['id']: row for row in imported.get('rows', [])}
    imported_values = imported_set_values(source_rows.values(), edits)
    result = []
    for ident, row in source_rows.items():
        result.append({**imported_values[ident], 'id': ident, 'origin': 'garmin', 'edited': ident in edits,
                       'recorded': row['data'], 'recorded_weight_grams': row['recorded_weight_grams'], 'conflict': None})
    for ident, edit in edits.items():
        if ident in source_rows:
            continue
        effective = {**edit['base'], **edit['changes']}
        # A new or corrected matching set may be the same physical effort.
        known = edit['known']
        if isinstance(known, list):
            known = {key: overlap_signature(imported_values[key]) for key in known if key in imported_values}
        overlap = any(
            not candidate['excluded'] and known.get(key) != overlap_signature(candidate)
            and may_overlap(effective, candidate)
            for key, candidate in imported_values.items()
        )
        result.append({**effective, 'id': ident, 'origin': 'local', 'edited': True, 'recorded': None,
                       'recorded_weight_grams': None,
                       'conflict': 'unmatched' if edit['imported'] else 'overlap' if overlap else None})
    return result


def set_revision(data):
    values = {key: data[key] for key in SetInput.model_fields if key != 'expected_revision'}
    snapshot = [values, data['recorded'], data['edited'], data['conflict']]
    return sha256(json.dumps(snapshot, sort_keys=True).encode()).hexdigest()


def check_set_revision(imported, edits, set_id, expected):
    if expected is None:
        return
    current = next((item for item in workout_sets(imported, edits) if item['id'] == set_id), None)
    if current is None or set_revision(current) != expected:
        raise HTTPException(409, 'This set changed. Reopen the workout to review it.')


def present_workout(activity, imported, edits, overrides, garmin, builtin):
    sets = workout_sets(imported, edits)
    for item in sets:
        key = item['exercise']
        item['label'] = item['custom_name'] or (exercise_label(key.split(':', 1)[1]) if key else 'Unidentified exercise')
        item['mapping'] = effective_mapping(key, overrides, garmin, builtin)
        item['revision'] = set_revision(item)
    return {'id': activity['id'], 'name': activity['name'], 'date': activity['start_time'][:10],
            'status': imported.get('status', 'pending'), 'message': imported.get('message'), 'sets': sets}


def workspace(source):
    imports = read_records(source, 'strength_import')
    edits = read_records(source, 'strength_edits')
    overrides = read_records(source, 'strength_mapping')
    garmin, builtin, version, builtin_version = catalogue(source)
    activities = sorted(strength_activities(source), key=lambda a: (a['start_time'], a['id']), reverse=True)
    workouts = [present_workout(a, imports.get(a['id'], {}), edits.get(a['id'], {}), overrides, garmin, builtin)
                for a in activities]
    return {'workouts': workouts, 'regions': REGIONS, 'catalogue_version': version, 'library_version': builtin_version,
            'catalogue_count': len(garmin), 'library_count': len(builtin)}


def export(source):
    return {**workspace(source), 'mapping_overrides': read_records(source, 'strength_mapping'),
            'local_edits': read_records(source, 'strength_edits')}


@router.get('')
def get_workspace(source: Source = 'demo'):
    return workspace(source)


@router.get('/regions')
def get_regions():
    return REGIONS


def observed_exercises(db, source):
    entries = db.execute(
        "SELECT kind, payload FROM records WHERE source=? AND kind IN ('strength_import', 'strength_edits')",
        (source,),
    )
    keys = set()
    for entry in entries:
        data = json.loads(entry['payload'])
        if entry['kind'] == 'strength_import':
            keys.update(row['data']['exercise'] for row in data['rows'])
        else:
            keys.update(edit['changes'].get('exercise', edit['base'].get('exercise')) for edit in data.values())
    return {key: {'label': exercise_label(key.split(':', 1)[1])}
            for key in keys if key and not key.startswith('custom:')}


@router.get('/catalogue')
def get_catalogue(source: Source = 'demo'):
    garmin, builtin, _, _ = catalogue(source)
    with store.connect() as db:
        observed = observed_exercises(db, source)
    return {key: {'label': entry['label']} for key, entry in {**observed, **builtin, **garmin}.items()}


@router.post('/catalogue')
async def refresh_catalogue():
    try:
        async with httpx.AsyncClient(timeout=12, follow_redirects=False, trust_env=False) as client:
            async with client.stream('GET', CATALOG_URL) as response:
                response.raise_for_status()
                content = bytearray()
                async for block in response.aiter_bytes():
                    content.extend(block)
                    if len(content) > 2 * 1024 * 1024:
                        raise ValueError('Exercise catalogue too large.')
        entries = catalogue_entries(json.loads(content), 'garmin')
        if not entries:
            raise ValueError('Empty exercise catalogue.')
    except (ValueError, httpx.HTTPError):
        raise HTTPException(503, 'Could not load the Garmin exercise catalogue. Existing mappings are still available.') from None
    snapshot = catalogue_snapshot(entries)
    with store.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        current = get_record(db, 'live', 'strength_catalogue', 'current')
        snapshot['builtin'] = current.get('builtin', BUILTIN)
        snapshot['builtin_version'] = current.get('builtin_version', BUILTIN_VERSION)
        change_records(db, 'live', 'strength_catalogue', 'current', snapshot)
    return {'count': len(entries), 'version': snapshot['version']}


@router.get('/workouts/{ident}')
def get_workout(ident: str, source: Source = 'demo'):
    activity = require_workout(source, ident)
    garmin, builtin, _, _ = catalogue(source)
    return present_workout(activity, store.get(source, 'strength_import', ident) or {},
                           store.get(source, 'strength_edits', ident) or {},
                           read_records(source, 'strength_mapping'), garmin, builtin)


@router.post('/workouts/{ident}/import')
async def import_workout(ident: str):
    require_workout('live', ident)
    if sync.state['running'] or sync.operation_lock.locked():
        raise HTTPException(409, 'Wait for the current Garmin operation before loading strength sets.')
    async with sync.operation_lock:
        try:
            async with adapter() as client:
                payload = await client.call('get_activity_exercise_sets', {'activity_id': ident})
            rows = parse_sets(payload)
            save_import(ident, 'imported' if rows else 'empty', rows)
        except NoData as exc:
            if exc.code == 'no_data':
                save_import(ident, 'empty', [])
            else:
                save_import(ident, 'failed', message=str(exc))
        except GarminError as exc:
            if exc.code == 'busy':
                raise HTTPException(409, str(exc)) from None
            save_import(ident, 'failed', message=str(exc))
            if exc.code in {'rate_limited', 'authentication', 'configuration', 'connection'}:
                raise HTTPException(503, str(exc)) from None
        except ValueError:
            save_import(ident, 'failed', message='Garmin returned an unrecognized strength set format.')
    return get_workout(ident, 'live')


def update_edit(edits, set_id, row, known, changes):
    existing = edits.get(set_id, {})
    updated = dict(existing.get('changes', {}))
    if row:
        recorded = row['data']
        effective = {**recorded, **updated}
        if any(key in changes and changes[key] != effective[key] for key in LOAD_FIELDS):
            # A weight and its interpretation form one correction. Retaining a
            # unit alone could reinterpret a later Garmin measurement.
            load = {key: changes.get(key, effective[key]) for key in LOAD_FIELDS}
            for key in LOAD_FIELDS:
                updated.pop(key, None)
            if any(load[key] != recorded[key] for key in LOAD_FIELDS):
                updated.update(load)
        for key, value in changes.items():
            if key in LOAD_FIELDS or value == effective[key]:
                continue
            if value == recorded[key]:
                updated.pop(key, None)
            else:
                updated[key] = value
        if not updated:
            edits.pop(set_id, None)
            return
    else:
        updated.update(changes)
    edits[set_id] = {
        'base': row['data'] if row else existing.get('base', {}),
        'changes': updated,
        'known': existing['known'] if existing else known,
        'imported': row is not None or existing.get('imported', False),
    }


@router.put('/workouts/{ident}/sets/{set_id}')
def save_set(ident: str, set_id: str, body: SetInput):
    require_workout('live', ident)
    with store.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        pin_library(db)
        imported = get_record(db, 'live', 'strength_import', ident)
        rows = {row['id']: row for row in imported.get('rows', [])}
        edits = get_record(db, 'live', 'strength_edits', ident)
        if set_id != 'new' and set_id not in rows and set_id not in edits:
            raise HTTPException(404, 'Strength set no longer exists. Reopen the workout.')
        if set_id != 'new':
            check_set_revision(imported, edits, set_id, body.expected_revision)
        data = body.model_dump(exclude={'expected_revision'})
        if body.custom_name:
            data['exercise'] = 'custom:' + body.custom_name.casefold()
        if set_id == 'new' and not data['exercise']:
            raise HTTPException(422, 'Choose an exercise or enter a custom exercise name.')
        key = data['exercise']
        if key and not body.custom_name:
            available = get_record(db, 'live', 'strength_catalogue', 'current')
            if (key not in available.get('entries', {}) and key not in available.get('builtin', BUILTIN)
                    and key not in observed_exercises(db, 'live')):
                raise HTTPException(422, 'Choose a listed exercise or enter a custom exercise name.')
        ident_set = uuid4().hex if set_id == 'new' else set_id
        known = overlap_snapshot(rows.values(), edits) if set_id == 'new' else {}
        update_edit(edits, ident_set, rows.get(set_id), known, data)
        change_records(db, 'live', 'strength_edits', ident, edits)
    return get_workout(ident, 'live')


@router.delete('/workouts/{ident}/sets/{set_id}')
def reset_set(ident: str, set_id: str, expected_revision: str | None = None):
    require_workout('live', ident)
    with store.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        edits = get_record(db, 'live', 'strength_edits', ident)
        imported = get_record(db, 'live', 'strength_import', ident)
        check_set_revision(imported, edits, set_id, expected_revision)
        edits.pop(set_id, None)
        change_records(db, 'live', 'strength_edits', ident, edits)
    return get_workout(ident, 'live')


@router.post('/workouts/{ident}/sets/{set_id}/keep')
def keep_set(ident: str, set_id: str, expected_revision: str | None = None):
    require_workout('live', ident)
    with store.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        edits = get_record(db, 'live', 'strength_edits', ident)
        imported = get_record(db, 'live', 'strength_import', ident)
        check_set_revision(imported, edits, set_id, expected_revision)
        known = overlap_snapshot(imported.get('rows', []), edits)
        if set_id not in edits or set_id in known:
            raise HTTPException(409, 'This set no longer needs review.')
        edits[set_id].update(known=known, imported=False)
        change_records(db, 'live', 'strength_edits', ident, edits)
    return get_workout(ident, 'live')


@router.put('/workouts/{ident}/tags')
def tag_sets(ident: str, body: TagUpdate):
    require_workout('live', ident)
    with store.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        rows = {row['id']: row for row in get_record(db, 'live', 'strength_import', ident).get('rows', [])}
        edits = get_record(db, 'live', 'strength_edits', ident)
        changes = body.model_dump(exclude={'ids'}, exclude_none=True)
        for set_id in dict.fromkeys(body.ids):
            if set_id not in rows and set_id not in edits:
                raise HTTPException(404, 'A selected set no longer exists. Reopen the workout.')
            if changes:
                update_edit(edits, set_id, rows.get(set_id), {}, changes)
        change_records(db, 'live', 'strength_edits', ident, edits)
    return get_workout(ident, 'live')


@router.get('/mapping')
def mapping_impact(exercise: str):
    workouts = workspace('live')['workouts']
    matches = [{'id': workout['id'], 'name': workout['name'], 'date': workout['date'],
                'sets': sum(item['exercise'] == exercise for item in workout['sets'])} for workout in workouts]
    affected = [match for match in matches if match['sets']]
    return {'workouts': affected, 'sets': sum(match['sets'] for match in affected)}


@router.put('/mapping')
def save_mapping(exercise: str, body: MuscleMapping):
    if not mapping_impact(exercise)['sets']:
        raise HTTPException(404, 'Exercise not found in your strength history.')
    store.put('live', 'strength_mapping', exercise, body.model_dump())
    return {'saved': True}


@router.delete('/mapping')
def reset_mapping(exercise: str):
    with store.connect() as db:
        db.execute("DELETE FROM records WHERE source='live' AND kind='strength_mapping' AND id=?", (exercise,))
    return {'saved': True}
