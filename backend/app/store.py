"""SQLite persistence. Demo and live datasets never share records."""
import json
import os
import sqlite3
from pathlib import Path
from contextlib import contextmanager

DATA_DIR = Path(os.getenv('APP_DATA_DIR', './data')).resolve()
DB_PATH = DATA_DIR / 'nowhere.sqlite3'

@contextmanager
def connect():
    DATA_DIR.mkdir(parents=True, exist_ok=True, mode=0o700)
    DATA_DIR.chmod(0o700)
    if DB_PATH.is_symlink():
        raise RuntimeError('Database paths must not be symbolic links.')
    if DB_PATH.exists():
        DB_PATH.chmod(0o600)
    db = sqlite3.connect(DB_PATH, timeout=30)
    DB_PATH.chmod(0o600)
    db.row_factory = sqlite3.Row
    try:
        yield db
        db.commit()
    finally:
        db.close()

def init():
    os.umask(0o077)
    # Preserve the existing database, including committed WAL data, on first branded launch.
    legacy = DATA_DIR / 'stride.sqlite3'
    if DB_PATH.name == 'nowhere.sqlite3' and not DB_PATH.exists() and legacy.is_file():
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        temporary = DATA_DIR / 'nowhere-migration.sqlite3'
        with sqlite3.connect(legacy) as source, sqlite3.connect(temporary) as target:
            source.backup(target)
        temporary.replace(DB_PATH)
    for path in [legacy, Path(str(legacy) + '-wal'), Path(str(legacy) + '-shm'), Path(str(DB_PATH) + '-wal'), Path(str(DB_PATH) + '-shm')]:
        if path.is_file() and not path.is_symlink():
            path.chmod(0o600)
    with connect() as db:
        db.executescript('''
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS records (
          source TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL,
          payload TEXT NOT NULL, PRIMARY KEY(source, kind, id));
        CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, payload TEXT NOT NULL);
        ''')

def put(source, kind, ident, payload):
    with connect() as db:
        db.execute('INSERT INTO records VALUES(?,?,?,?) ON CONFLICT(source,kind,id) DO UPDATE SET payload=excluded.payload',
                   (source, kind, str(ident), json.dumps(payload, allow_nan=False)))

def get(source, kind, ident):
    with connect() as db:
        row = db.execute('SELECT payload FROM records WHERE source=? AND kind=? AND id=?', (source, kind, str(ident))).fetchone()
    return json.loads(row['payload']) if row else None

def records(source, kind):
    with connect() as db:
        rows = db.execute('SELECT payload FROM records WHERE source=? AND kind=?', (source, kind)).fetchall()
    return [json.loads(r['payload']) for r in rows]

def setting(key, default=None):
    with connect() as db:
        row = db.execute('SELECT payload FROM settings WHERE key=?', (key,)).fetchone()
    return json.loads(row['payload']) if row else default

def set_setting(key, value):
    with connect() as db:
        db.execute('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload', (key, json.dumps(value)))


def named_records(source, kind):
    with connect() as db:
        rows = db.execute('SELECT id, payload FROM records WHERE source=? AND kind=?', (source, kind)).fetchall()
    return [{'name': r['id'], 'payload': json.loads(r['payload'])} for r in rows]
