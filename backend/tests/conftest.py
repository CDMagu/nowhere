import pytest
from fastapi.testclient import TestClient
from backend.app import store, sync
from backend.app.main import app

@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setenv('GARMINTOKENS', str(tmp_path / 'tokens'))
    monkeypatch.setattr(store, 'DATA_DIR', tmp_path)
    monkeypatch.setattr(store, 'DB_PATH', tmp_path / 'test.sqlite3')
    store.init()
    sync.state.update(running=False, phase='idle', imported=0, completed=0, total=0, warnings=[], error=None)
    sync.task = None
    return tmp_path

@pytest.fixture
def client(db):
    with TestClient(app, base_url='http://localhost') as client:
        yield client
