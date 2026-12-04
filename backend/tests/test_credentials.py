"""Credential lifecycle tests use synthetic files exclusively."""
import json
import os
import subprocess
import sys
from pathlib import Path
import pytest
from backend.app import credentials, store, sync


def test_separate_store_and_path_guards(db, monkeypatch):
    assert credentials.data_dir() not in credentials.token_dir().parents
    monkeypatch.setenv('GARMINTOKENS', str(credentials.data_dir() / 'tokens'))
    with pytest.raises(credentials.CredentialError):
        credentials.token_dir()


@pytest.mark.parametrize('data_path,token_path', [
    ('fitness', 'fitness'),
    ('fitness', 'intermediate/../fitness'),
    ('intermediate/../fitness', 'fitness'),
    ('fitness', 'fitness/tokens'),
    ('fitness', 'intermediate/../fitness/tokens'),
    ('fitness/history', 'fitness'),
    ('fitness/history', 'intermediate/../fitness'),
    ('tokens.control', 'tokens'),
    ('tokens.control/fitness', 'tokens'),
])
def test_overlapping_storage_rejected_before_mutation(tmp_path, monkeypatch, data_path, token_path):
    root = tmp_path.resolve()
    monkeypatch.setenv('APP_DATA_DIR', str(root / data_path))
    monkeypatch.setenv('GARMINTOKENS', str(root / token_path))
    sentinel = root / 'unrelated.txt'
    sentinel.write_text('keep')
    before = sentinel.stat().st_mode
    with pytest.raises(credentials.CredentialError):
        credentials.prepare()
    assert list(root.iterdir()) == [sentinel]
    assert sentinel.stat().st_mode == before
    assert sentinel.read_text() == 'keep'


def test_disjoint_storage_alias_is_canonical(tmp_path, monkeypatch):
    root = tmp_path.resolve()
    monkeypatch.setenv('APP_DATA_DIR', str(root / 'fitness'))
    monkeypatch.setenv('GARMINTOKENS', str(root / 'intermediate/../fitness-tokens'))
    credentials.prepare()
    assert credentials.token_dir() == root / 'fitness-tokens'
    assert credentials.control_dir() == root / 'fitness-tokens.control'


@pytest.mark.parametrize('target', ['root', 'home'])
def test_aliased_root_and_home_rejected(tmp_path, monkeypatch, target):
    root = tmp_path.resolve()
    home = root / 'home'
    monkeypatch.setattr(Path, 'home', lambda: home)
    monkeypatch.setenv('APP_DATA_DIR', str(root / 'fitness'))
    path = Path(root.anchor) / 'intermediate/..' if target == 'root' else home / 'intermediate/..'
    monkeypatch.setenv('GARMINTOKENS', str(path))
    with pytest.raises(credentials.CredentialError):
        credentials.token_dir()


def test_symlink_guard(db, tmp_path, monkeypatch):
    link = tmp_path / 'linked'
    link.symlink_to(credentials.token_dir(), target_is_directory=True)
    monkeypatch.setenv('GARMINTOKENS', str(link))
    with pytest.raises(credentials.CredentialError):
        credentials.prepare()


def test_disconnect_preserves_records_and_is_repeatable(client):
    store.put('live', 'activity', 'one', {'name': 'Synthetic activity'})
    assert client.post('/api/garmin/disconnect').status_code == 200
    assert client.post('/api/garmin/disconnect').status_code == 200
    assert not (credentials.token_dir() / 'garmin_tokens.json').exists()
    assert store.get('live', 'activity', 'one')['name'] == 'Synthetic activity'
    assert client.get('/api/status').json()['credentials']['disabled']
    assert client.post('/api/sync', json={}).status_code == 409
    with pytest.raises(credentials.CredentialError):
        credentials.require_access()


def test_busy_disconnect_does_not_remove_tokens(client):
    sync.state['running'] = True
    assert client.post('/api/garmin/disconnect').status_code == 409
    assert (credentials.token_dir() / 'garmin_tokens.json').exists()
    sync.state['running'] = False


def test_cross_process_lock(client):
    with credentials.lock():
        code = 'from backend.app.credentials import lock, CredentialBusy\ntry:\n with lock(): pass\nexcept CredentialBusy:\n raise SystemExit(42)'
        result = subprocess.run([sys.executable, '-c', code], capture_output=True)
        assert result.returncode == 42
        assert client.post('/api/garmin/disconnect').status_code == 409


def test_partial_cleanup_disables_access(client):
    unknown = credentials.token_dir() / 'unknown-file'
    unknown.write_text('synthetic')
    assert client.post('/api/garmin/disconnect').status_code == 503
    assert credentials.status()['disabled']
    unknown.unlink()
    assert client.post('/api/garmin/disconnect').status_code == 200


def test_legacy_cleanup_and_unrelated_file(db):
    legacy = credentials.legacy_dir()
    legacy.mkdir(parents=True)
    (legacy / 'oauth1_token.json').write_text('synthetic')
    (legacy / 'notes.txt').write_text('keep')
    assert credentials.status()['cleanup_required']
    credentials.remove_known(legacy)
    assert not credentials.status()['cleanup_required']
    assert (legacy / 'notes.txt').read_text() == 'keep'


def test_shared_copy_requires_review_and_is_not_silently_deleted(client):
    shared = credentials.shared_copy()
    shared.write_text('synthetic')
    assert credentials.status()['cleanup_required']
    assert client.post('/api/garmin/disconnect').status_code == 200
    assert shared.exists()
    assert credentials.status()['cleanup_required']


def test_remote_disable_persists_and_enable_is_explicit(client, monkeypatch):
    monkeypatch.setenv('GARMIN_MCP_URL', 'https://example.com/mcp')
    assert client.post('/api/garmin/disconnect').status_code == 200
    with pytest.raises(credentials.CredentialError):
        credentials.require_access()
    assert client.post('/api/garmin/enable-remote').status_code == 200
    credentials.require_access()
    monkeypatch.delenv('GARMIN_MCP_URL')
    assert client.post('/api/garmin/enable-remote').status_code == 409


def test_permissions_and_secret_exclusion(client):
    secret = 'synthetic-credential-never-export'
    token = credentials.token_dir() / 'garmin_tokens.json'
    token.write_text(secret)
    credentials.prepare()
    if os.name != 'nt':
        assert token.stat().st_mode & 0o777 == 0o600
        assert credentials.token_dir().stat().st_mode & 0o777 == 0o700
    for route in ('/api/status', '/api/export?format=json', '/api/backup'):
        assert secret.encode() not in client.get(route).content


def test_symlink_token_cannot_delete_target(client, tmp_path):
    target = tmp_path / 'unrelated'
    target.write_text('keep')
    path = credentials.token_dir() / 'oauth1_token.json'
    path.symlink_to(target)
    assert client.post('/api/garmin/disconnect').status_code == 503
    assert target.read_text() == 'keep'
    assert credentials.marker('disabled').exists()


def test_native_defaults_outside_fitness_data(db, monkeypatch, tmp_path):
    monkeypatch.delenv('GARMINTOKENS')
    monkeypatch.setattr(Path, 'home', lambda: tmp_path / 'home')
    monkeypatch.setattr(sys, 'platform', 'darwin')
    assert credentials.token_dir() == tmp_path / 'home/Library/Application Support/nowhere/garmin'
    monkeypatch.setattr(sys, 'platform', 'linux')
    monkeypatch.setenv('XDG_DATA_HOME', str(tmp_path / 'xdg'))
    assert credentials.token_dir() == tmp_path / 'xdg/nowhere/garmin'


def test_vendored_auth_can_suppress_base64(tmp_path, monkeypatch):
    import importlib.util
    source = Path(__file__).resolve().parents[2] / 'vendor/garmin_mcp/src/garmin_mcp/auth_cli.py'
    spec = importlib.util.spec_from_file_location('tested_auth_cli', source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    token_dir = tmp_path / 'tokens'
    token_dir.mkdir()
    base64_path = tmp_path / 'redundant-copy'
    class FakeGarmin:
        def __init__(self, **kwargs):
            self.client = self
        def login(self):
            return None, None
        def dump(self, directory):
            (Path(directory) / 'garmin_tokens.json').write_text('{"synthetic": true}')
    monkeypatch.setattr(module, 'Garmin', FakeGarmin)
    monkeypatch.setattr(module, 'get_credentials', lambda: ('synthetic@example.test', 'synthetic'))
    monkeypatch.setattr(module, '_verify_saved_tokens', lambda *a, **k: (True, 'Synthetic User'))
    assert module.authenticate(str(token_dir), str(base64_path), True, no_base64=True)
    assert not base64_path.exists()
    assert (token_dir / 'garmin_tokens.json').exists()


def test_auth_script_cleans_legacy_and_reconnects(db, monkeypatch):
    import runpy
    script = Path(__file__).resolve().parents[2] / 'scripts/auth.py'
    legacy = credentials.legacy_dir()
    legacy.mkdir(parents=True)
    (legacy / 'garmin_tokens.json').write_text('old-synthetic')
    credentials.shared_copy().write_text('old-base64')
    monkeypatch.setattr('builtins.input', lambda _: 'y')
    def fake_auth(args, **kwargs):
        assert '--no-base64' in args
        assert 'vendor' in kwargs['env']['PYTHONPATH']
        (credentials.token_dir() / 'garmin_tokens.json').write_text('fresh-synthetic')
        return 0
    monkeypatch.setattr(subprocess, 'call', fake_auth)
    module = runpy.run_path(str(script), run_name='auth_test')
    assert module['main']() == 0
    assert not credentials.legacy_pending()
    assert not credentials.shared_copy().exists()
    assert not credentials.status()['disabled']
    credentials.require_access()
