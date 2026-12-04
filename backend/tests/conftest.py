import pytest
from fastapi.testclient import TestClient
from backend.app import store, sync
from backend.app.main import app

@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setenv('GARMINTOKENS', str(tmp_path / 'credentials' / 'tokens'))
    monkeypatch.setenv('APP_DATA_DIR', str(tmp_path / 'fitness'))
    monkeypatch.setenv('GARMINTOKENS_BASE64', str(tmp_path / 'legacy-base64'))
    monkeypatch.setattr(store, 'DATA_DIR', tmp_path)
    monkeypatch.setattr(store, 'DB_PATH', tmp_path / 'test.sqlite3')
    from backend.app import credentials
    credentials.prepare()
    (credentials.token_dir() / 'garmin_tokens.json').write_text('{}')
    store.init()
    sync.state.update(running=False, phase='idle', imported=0, completed=0, total=0, warnings=[], error=None)
    sync.task = None
    return tmp_path

@pytest.fixture
def client(db):
    with TestClient(app, base_url='http://localhost') as client:
        yield client
