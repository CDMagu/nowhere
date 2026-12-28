"""Versioned exercise references used to attribute recorded sets to body regions."""
import hashlib
import json
import re
from pathlib import Path

CATALOG_URL = 'https://connect.garmin.com/web-data/exercises/Exercises.json'
REGIONS = {
    'CHEST': 'Chest', 'SHOULDERS': 'Shoulders', 'BICEPS': 'Biceps', 'TRICEPS': 'Triceps',
    'FOREARM': 'Forearms', 'ABS': 'Abdominals', 'OBLIQUES': 'Obliques', 'TRAPS': 'Upper back',
    'LATS': 'Lats', 'LOWER_BACK': 'Lower back', 'GLUTES': 'Glutes', 'HIPS': 'Hips',
    'ABDUCTORS': 'Outer thighs', 'ADDUCTORS': 'Inner thighs', 'QUADS': 'Quadriceps',
    'HAMSTRINGS': 'Hamstrings', 'CALVES': 'Calves',
}
BUILTIN_VERSION = 'garmin-reference-2026-12-24-v1'
KEY_PATTERN = re.compile(r'[A-Z0-9_]{1,120}')


def exercise_key(category, name):
    if all(isinstance(part, str) and KEY_PATTERN.fullmatch(part) for part in (category, name)):
        return f'{category}:{name}'
    return None


def exercise_label(name):
    return name.strip('_').replace('_', ' ').title()


def catalogue_entries(payload, source):
    if not isinstance(payload, dict) or not isinstance(payload.get('categories'), dict):
        raise ValueError('Unexpected Garmin exercise catalogue.')
    entries = {}
    for category, group in payload['categories'].items():
        exercises = group.get('exercises') if isinstance(group, dict) else None
        if not isinstance(exercises, dict):
            continue
        for name, values in exercises.items():
            key = exercise_key(category, name)
            if not key or not isinstance(values, dict):
                continue
            primary = values.get('primaryMuscles')
            secondary = values.get('secondaryMuscles')
            if not isinstance(primary, list) or not isinstance(secondary, list):
                continue
            primary = list(dict.fromkeys(v for v in primary if isinstance(v, str) and v in REGIONS))
            secondary = list(dict.fromkeys(v for v in secondary if isinstance(v, str) and v in REGIONS and v not in primary))
            entries[key] = {'label': exercise_label(name), 'primary': primary, 'secondary': secondary,
                            'source': source, 'reference': CATALOG_URL, 'reviewed': True}
    return entries


BUILTIN = catalogue_entries(json.loads(Path(__file__).with_name('strength_exercises.json').read_text()), 'library')


def catalogue_snapshot(entries):
    version = hashlib.sha256(json.dumps(entries, sort_keys=True).encode()).hexdigest()
    return {'version': version, 'entries': entries, 'builtin': BUILTIN, 'builtin_version': BUILTIN_VERSION}
