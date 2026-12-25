from contextlib import asynccontextmanager
import sqlite3

import pytest

from backend.app import store, strength
from backend.app.garmin import GarminError, NoData
from backend.app.strength_catalog import BUILTIN, catalogue_entries, catalogue_snapshot

SQUAT = 'SQUAT:BARBELL_BACK_SQUAT'
BENCH = 'BENCH_PRESS:BARBELL_BENCH_PRESS'


def activity(ident='42', day='2024-12-20'):
    store.put('live', 'activity', ident, {
        'id': ident, 'name': 'Test lift', 'type': 'strength_training',
        'start_time': day + 'T10:00:00', 'duration_seconds': 2200,
    })


def active(start='2024-12-20T10:00:00.0', weight=50000, reps=5, key=SQUAT, duration=31):
    category, name = key.split(':')
    return {'setType': 'ACTIVE', 'startTime': start, 'duration': duration,
            'weight': weight, 'repetitionCount': reps,
            'exercises': [{'category': category, 'name': name, 'probability': 100}]}


@pytest.fixture
def responses(monkeypatch):
    class Connector:
        values = []
        async def call(self, tool, args):
            assert tool == 'get_activity_exercise_sets'
            assert 'activity_id' in args
            value = self.values.pop(0)
            if isinstance(value, Exception):
                raise value
            return value

    connector = Connector()

    @asynccontextmanager
    async def adapter():
        yield connector

    monkeypatch.setattr(strength, 'adapter', adapter)
    return connector.values


def test_import_shapes_and_refresh_preserve_corrections(client, responses):
    activity()
    assert client.get('/api/dashboard?source=live&sport=strength&end=2024-12-20').json()['summary']['sessions'] == 1
    endpoint = '/api/strength/workouts/42'
    assert client.get(endpoint + '?source=live').json()['status'] == 'pending'
    timed = active(start='2024-12-20T10:01:00.0', weight=0, reps=None, key='PLANK:PLANK', duration=40)
    responses.extend([
        {'exerciseSets': [active(), {'setType': 'REST', 'weight': -1}, timed]},
        {'exerciseSets': [timed, active(weight=52000, reps=6)]},
        {'exerciseSets': timed},
    ])
    imported = client.post(endpoint + '/import').json()
    assert imported['status'] == 'imported'
    squat, hold = imported['sets']
    assert (squat['exercise'], squat['load'], squat['recorded_weight_grams']) == (SQUAT, 50, 50000)
    assert (hold['reps'], hold['seconds'], hold['load_kind']) == (None, 40, 'bodyweight')
    corrected = client.put(endpoint + '/sets/' + squat['id'], json={
        **squat['recorded'], 'classification': 'working', 'reps': 8, 'tags': [' Heavy ', 'HEAVY'],
    })
    assert corrected.status_code == 200
    refreshed = client.post(endpoint + '/import').json()['sets']
    assert [item['id'] for item in refreshed] == [hold['id'], squat['id']]
    assert (refreshed[1]['load'], refreshed[1]['reps'], refreshed[1]['tags']) == (52, 8, ['heavy'])
    assert refreshed[1]['recorded']['reps'] == 6
    unmatched = client.post(endpoint + '/import').json()['sets'][1]
    assert unmatched['conflict'] == 'unmatched'
    kept = client.post(endpoint + f"/sets/{squat['id']}/keep").json()['sets'][1]
    assert kept['origin'] == 'local' and not kept['conflict']
    assert (kept['reps'], kept['load']) == (8, 52)


def test_retry_partial_and_summary_only_edits(client, responses):
    activity()
    endpoint = '/api/strength/workouts/42'
    responses.extend([
        NoData(code='unavailable_tool'), {'unsupported': True}, NoData(),
        {'exerciseSets': [active()]}, GarminError('Temporary failure'),
    ])
    assert client.post(endpoint + '/import').json()['status'] == 'failed'
    assert client.post(endpoint + '/import').json()['status'] == 'failed'
    assert client.post(endpoint + '/import').json()['status'] == 'empty'
    added = client.put(endpoint + '/sets/new', json={
        'exercise': SQUAT, 'reps': 5, 'load': 50, 'load_kind': 'added',
    })
    assert added.status_code == 200
    local = added.json()['sets'][0]
    imported = client.post(endpoint + '/import').json()
    assert [item['conflict'] for item in imported['sets']] == [None, 'overlap']
    retained = client.post(endpoint + '/import').json()
    assert retained['status'] == 'failed' and len(retained['sets']) == 2
    tagged = client.put(endpoint + '/tags', json={'ids': [local['id']], 'classification': 'warmup',
                                                      'tags': [' Technique ', 'technique']})
    assert tagged.json()['sets'][1]['tags'] == ['technique']
    assert tagged.json()['sets'][1]['classification'] == 'warmup'
    assert len(client.delete(endpoint + f"/sets/{local['id']}").json()['sets']) == 1


def test_mapping_override_and_backup_restore(client, db, monkeypatch):
    activity()
    activity('43')
    for ident in ('42', '43'):
        result = client.put(f'/api/strength/workouts/{ident}/sets/new', json={'exercise': SQUAT, 'reps': 10,
                            'load': 24, 'unit': 'lb', 'load_basis': 'per_hand', 'load_kind': 'added', 'tags': ['form']})
        assert result.status_code == 200
    endpoint = '/api/strength/mapping'
    query = {'exercise': SQUAT}
    assert client.get(endpoint, params=query).json()['sets'] == 2
    assert client.put(endpoint, params=query, json={'primary': ['QUADS'], 'secondary': ['QUADS']}).status_code == 422
    assert client.put(endpoint, params=query, json={'primary': ['ABS'], 'secondary': []}).status_code == 200
    store.put('live', 'strength_catalogue', 'current', catalogue_snapshot({
        SQUAT: {**BUILTIN[SQUAT], 'primary': ['GLUTES'], 'secondary': [], 'source': 'garmin'},
    }))
    strength_export = client.get('/api/export?source=live&format=json').json()['strength']
    assert strength_export['mapping_overrides'][SQUAT]['primary'] == ['ABS']
    assert all(workout['sets'][0]['mapping']['source'] == 'user' for workout in strength_export['workouts'])
    backup = db / 'restore.sqlite3'
    backup.write_bytes(client.get('/api/backup').content)
    with sqlite3.connect(backup) as restored:
        assert restored.execute("SELECT count(*) FROM records WHERE kind='strength_edits'").fetchone()[0] == 2
    monkeypatch.setattr(store, 'DB_PATH', backup)
    assert client.get('/api/export?source=live&format=json').json()['strength'] == strength_export
    assert client.delete(endpoint, params=query).status_code == 200
    restored = client.get('/api/strength?source=live').json()
    assert restored['workouts'][0]['sets'][0]['mapping']['source'] == 'garmin'
    assert restored['workouts'][0]['sets'][0]['mapping']['primary'] == ['GLUTES']
    assert not client.get('/api/export?source=demo&format=json').json()['strength']['mapping_overrides']


def test_reconcile_ambiguous_rows_and_exact_catalogue_identity():
    first = strength.reconcile([], strength.parse_sets({'exerciseSets': [active(), active(start='second', key=BENCH)]}))
    swapped = strength.reconcile(first, strength.parse_sets({'exerciseSets': [
        active(key=BENCH), active(start='second'),
    ]}))
    assert not {row['id'] for row in swapped} & {row['id'] for row in first}
    edited_and_swapped = strength.reconcile(first, strength.parse_sets({'exerciseSets': [
        active(key=BENCH, weight=32000), active(start='second', weight=52000),
    ]}))
    assert not {row['id'] for row in edited_and_swapped} & {row['id'] for row in first}
    variants = catalogue_entries({'categories': {
        'PLANK': {'exercises': {'PLANK': {'primaryMuscles': ['ABS'], 'secondaryMuscles': ['ABS', 'CHEST']}}},
        'SUSPENSION': {'exercises': {'PLANK': {'primaryMuscles': ['GLUTES'], 'secondaryMuscles': []}}},
    }}, 'garmin')
    assert variants['PLANK:PLANK']['secondary'] == ['CHEST']
    assert variants['SUSPENSION:PLANK']['primary'] == ['GLUTES']


def test_unidentified_candidates_and_empty_override():
    ambiguous = active()
    ambiguous['exercises'] += [{'category': 'ROW', 'name': 'BARBELL_ROW', 'probability': 100}]
    assert strength.parse_sets([ambiguous])[0]['data']['exercise'] is None
    assert strength.effective_mapping(SQUAT, {SQUAT: {'primary': [], 'secondary': []}}, BUILTIN, BUILTIN)['source'] == 'user'


def test_repeated_exercise_reorder_reviews_edits(client, responses):
    activity()
    endpoint = '/api/strength/workouts/42'
    responses.extend([
        {'exerciseSets': [active(), active(start='second', weight=35000)]},
        {'exerciseSets': [active(weight=36000), active(start='second', weight=52000)]},
    ])
    first = client.post(endpoint + '/import').json()['sets'][0]
    assert client.put(endpoint + f"/sets/{first['id']}", json={**first['recorded'], 'reps': 8}).status_code == 200
    refreshed = client.post(endpoint + '/import').json()['sets']
    assert [item['reps'] for item in refreshed] == [5, 5, 8]
    assert refreshed[-1]['conflict'] == 'unmatched'


def test_timed_sets_use_duration_for_overlap():
    recorded = {'exercise': 'PLANK:PLANK', 'reps': 0, 'seconds': 15, 'load': 0, 'unit': 'kg'}
    assert not strength.may_overlap({**recorded, 'seconds': 60}, recorded)
    assert strength.may_overlap({**recorded, 'seconds': 16}, recorded)


def test_keep_and_edit_imported_exercise_outside_catalogue(client, responses):
    activity()
    endpoint = '/api/strength/workouts/42'
    responses.extend([{'exerciseSets': [active(key='NEW_CATEGORY:NEW_LIFT')]}, {'exerciseSets': []}])
    first = client.post(endpoint + '/import').json()['sets'][0]
    path = endpoint + f"/sets/{first['id']}"
    payload = {**first['recorded'], 'reps': 8}
    assert client.put(path, json=payload).status_code == 200
    assert client.post(endpoint + '/import').json()['sets'][0]['conflict'] == 'unmatched'
    assert client.post(path + '/keep').status_code == 200
    amended = client.put(path, json={**payload, 'reps': 9})
    assert amended.status_code == 200
    assert amended.json()['sets'][0]['reps'] == 9
    catalogue = client.get('/api/strength/catalogue?source=live').json()
    assert catalogue['NEW_CATEGORY:NEW_LIFT']['label'] == 'New Lift'
    added = client.put(endpoint + '/sets/new', json={**payload, 'reps': 6})
    assert added.status_code == 200
    assert {item['exercise'] for item in added.json()['sets']} == {'NEW_CATEGORY:NEW_LIFT'}


def test_activity_strength_classification_uses_current_summary(client):
    activity()
    store.put('live', 'detail', '42', {'activity': {'id': '42', 'type': 'cardio_training',
                                                 'name': 'Older record', 'duration_seconds': 2000}})
    detail = client.get('/api/activities/42?source=live').json()['activity']
    assert detail['sport'] == 'strength'
    assert detail['type'] == 'strength_training'
    assert detail['duration_seconds'] == 2000
    assert client.get('/api/strength/workouts/42?source=live').status_code == 200

def test_bulk_tagging_with_unchanged_values_keeps_sets_unedited(client, responses):
    activity()
    endpoint = '/api/strength/workouts/42'
    responses.extend([{'exerciseSets': [active()]}, {'exerciseSets': []}])
    first = client.post(endpoint + '/import').json()['sets'][0]
    tagged = client.put(endpoint + '/tags', json={'ids': [first['id']], 'classification': 'unclassified', 'tags': []})
    assert tagged.status_code == 200
    assert tagged.json()['sets'][0]['edited'] is False
    assert client.post(endpoint + '/import').json()['sets'] == []


def test_deleted_same_exercise_set_does_not_inherit_another_sets_edit(client, responses):
    activity()
    endpoint = '/api/strength/workouts/42'
    responses.extend([
        {'exerciseSets': [active(weight=60000), active(start='second', weight=90000, reps=3)]},
        {'exerciseSets': [active(weight=92000, reps=3)]},
    ])
    first = client.post(endpoint + '/import').json()['sets'][0]
    assert client.put(endpoint + f"/sets/{first['id']}", json={**first['recorded'], 'reps': 8}).status_code == 200
    surviving, unmatched = client.post(endpoint + '/import').json()['sets']
    assert (surviving['load'], surviving['reps']) == (92, 3)
    assert (unmatched['id'], unmatched['load'], unmatched['reps'], unmatched['conflict']) == (first['id'], 60, 8, 'unmatched')


def test_corrected_imported_exercise_can_overlap_local_set(client, responses):
    activity()
    endpoint = '/api/strength/workouts/42'
    responses.append({'exerciseSets': [active(key=BENCH)]})
    local = client.put(endpoint + '/sets/new', json={
        'exercise': SQUAT, 'reps': 5, 'load': 50, 'load_kind': 'added',
    }).json()['sets'][0]
    imported, _ = client.post(endpoint + '/import').json()['sets']
    path = endpoint + f"/sets/{imported['id']}"
    edited = client.put(path, json={**imported['recorded'], 'exercise': SQUAT}).json()['sets']
    assert edited[1]['id'] == local['id'] and edited[1]['conflict'] == 'overlap'
    kept = client.post(endpoint + f"/sets/{local['id']}/keep").json()['sets']
    assert kept[1]['conflict'] is None
    tagged = client.put(endpoint + '/tags', json={'ids': [imported['id']], 'tags': ['technique']}).json()['sets']
    assert tagged[1]['conflict'] is None


def test_tagging_preserves_override_when_garmin_temporarily_matches_it(client, responses):
    activity()
    endpoint = '/api/strength/workouts/42'
    responses.extend([{'exerciseSets': [active(reps=reps)]} for reps in (5, 8, 6)])
    first = client.post(endpoint + '/import').json()['sets'][0]
    assert client.put(endpoint + f"/sets/{first['id']}", json={**first['recorded'], 'reps': 8}).status_code == 200
    assert client.post(endpoint + '/import').json()['sets'][0]['reps'] == 8
    assert client.put(endpoint + '/tags', json={'ids': [first['id']], 'tags': ['reviewed']}).status_code == 200
    corrected = client.post(endpoint + '/import').json()['sets'][0]
    assert (corrected['reps'], corrected['recorded']['reps'], corrected['tags']) == (8, 6, ['reviewed'])


def test_load_correction_keeps_amount_and_basis_together(client, responses):
    activity()
    endpoint = '/api/strength/workouts/42'
    responses.extend([{'exerciseSets': [active(weight=weight)]} for weight in (50000, 52000)])
    original = client.post(endpoint + '/import').json()['sets'][0]
    path = endpoint + f"/sets/{original['id']}"
    assert client.put(path, json={**original['recorded'], 'unit': 'lb', 'load_basis': 'per_hand'}).status_code == 200
    refreshed = client.post(endpoint + '/import').json()['sets'][0]
    assert (refreshed['load'], refreshed['unit'], refreshed['load_basis']) == (50, 'lb', 'per_hand')
    assert (refreshed['recorded']['load'], refreshed['recorded']['unit']) == (52, 'kg')
    reset = client.delete(path).json()['sets'][0]
    assert (reset['load'], reset['unit'], reset['load_basis']) == (52, 'kg', 'unspecified')


def test_deleted_identical_set_does_not_hide_a_surviving_set(client, responses):
    activity()
    endpoint = '/api/strength/workouts/42'
    responses.extend([
        {'exerciseSets': [active(), active(start='second')]},
        {'exerciseSets': [active()]},
    ])
    first = client.post(endpoint + '/import').json()['sets'][0]
    path = endpoint + f"/sets/{first['id']}"
    assert client.put(path, json={**first['recorded'], 'excluded': True}).status_code == 200
    surviving, unmatched = client.post(endpoint + '/import').json()['sets']
    assert not surviving['excluded'] and surviving['conflict'] is None
    assert (unmatched['id'], unmatched['excluded'], unmatched['conflict']) == (first['id'], True, 'unmatched')


def test_stale_set_edit_cannot_overwrite_a_refresh_or_another_edit(client, responses):
    activity()
    endpoint = '/api/strength/workouts/42'
    responses.extend([{'exerciseSets': [active(weight=weight)]} for weight in (50000, 52000)])
    before = client.post(endpoint + '/import').json()['sets'][0]
    refreshed = client.post(endpoint + '/import').json()['sets'][0]
    path = endpoint + f"/sets/{refreshed['id']}"
    assert client.put(path, json={**before['recorded'], 'expected_revision': before['revision'], 'reps': 8}).status_code == 409
    tagged = client.put(endpoint + '/tags', json={'ids': [refreshed['id']], 'tags': ['form']}).json()['sets'][0]
    assert client.put(path, json={**refreshed['recorded'], 'expected_revision': refreshed['revision'], 'reps': 8}).status_code == 409
    saved = client.put(path, json={**tagged['recorded'], 'expected_revision': tagged['revision'], 'tags': tagged['tags'],
                                   'reps': 8}).json()['sets'][0]
    assert (saved['load'], saved['reps'], saved['tags']) == (52, 8, ['form'])


def test_unidentified_set_correction_does_not_move_to_identified_set(client, responses):
    activity()
    endpoint = '/api/strength/workouts/42'
    responses.extend([
        {'exerciseSets': [{**active(), 'exercises': []}, active(start='second', key=BENCH)]},
        {'exerciseSets': [active(key=BENCH, weight=52000)]},
    ])
    first = client.post(endpoint + '/import').json()['sets'][0]
    path = endpoint + f"/sets/{first['id']}"
    assert client.put(path, json={**first['recorded'], 'exercise': SQUAT, 'reps': 8}).status_code == 200
    surviving, unmatched = client.post(endpoint + '/import').json()['sets']
    assert (surviving['exercise'], surviving['reps']) == (BENCH, 5)
    assert (unmatched['exercise'], unmatched['reps'], unmatched['conflict']) == (SQUAT, 8, 'unmatched')


def test_confirmed_different_load_bases_clear_possible_overlap(client, responses):
    activity()
    endpoint = '/api/strength/workouts/42'
    responses.append({'exerciseSets': [active(weight=20000)]})
    payload = {'exercise': SQUAT, 'reps': 5, 'load': 20, 'load_kind': 'added', 'load_basis': 'per_hand'}
    assert client.put(endpoint + '/sets/new', json=payload).status_code == 200
    imported, local = client.post(endpoint + '/import').json()['sets']
    assert local['conflict'] == 'overlap'
    updated = client.put(endpoint + f"/sets/{imported['id']}", json={**imported['recorded'], 'load_basis': 'total'})
    assert updated.json()['sets'][1]['conflict'] is None


def test_bilateral_dumbbell_overlap_compares_total_weight():
    item = {'exercise': 'BENCH_PRESS:DUMBBELL_BENCH_PRESS', 'reps': 5, 'seconds': None,
            'load': 10, 'unit': 'kg', 'load_kind': 'added', 'load_basis': 'per_hand'}
    assert strength.may_overlap(item, {**item, 'load': 20, 'load_basis': 'total'})
    assert strength.may_overlap({**item, 'load': 20, 'load_basis': 'total'}, item)
    assert not strength.may_overlap(item, {**item, 'load_basis': 'total'})


def test_stale_reset_or_discard_preserves_newer_edit(client, responses):
    activity()
    endpoint = '/api/strength/workouts/42'
    responses.append({'exerciseSets': [active()]})
    imported = client.post(endpoint + '/import').json()['sets'][0]
    path = endpoint + f"/sets/{imported['id']}"
    before = client.put(path, json={**imported['recorded'], 'reps': 8}).json()['sets'][0]
    after = client.put(path, json={**imported['recorded'], 'reps': 9}).json()['sets'][0]
    assert client.delete(path, params={'expected_revision': before['revision']}).status_code == 409
    assert client.get(endpoint + '?source=live').json()['sets'][0]['reps'] == 9
    assert client.delete(path, params={'expected_revision': after['revision']}).json()['sets'][0]['reps'] == 5
