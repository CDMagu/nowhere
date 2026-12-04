"""Publication checks must catch tracked private files and avoid printing secrets."""
import importlib.util
from pathlib import Path
import subprocess
import shutil
import pytest

# Git is a development tool and is intentionally absent from the runtime image.
pytestmark = pytest.mark.skipif(shutil.which("git") is None, reason="publication tests require Git")

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('release_check', ROOT / 'scripts/check_release.py')
release_check = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release_check)


def test_release_rejects_tracked_private_files(tmp_path, monkeypatch, capsys):
    subprocess.run(['git', 'init', '--quiet', str(tmp_path)], check=True)
    for name in release_check.REQUIRED:
        (tmp_path / name).write_text('Synthetic release document')
    (tmp_path / '.gitignore').write_text('.env\ndata/\ndocs/\n.private/\n.garminconnect/\nvendor/garmin_mcp/PATCHES.md\n')
    secret = 'synthetic-value-must-not-be-printed'
    (tmp_path / '.env').write_text('PASSWORD=' + secret)
    subprocess.run(['git', '-C', str(tmp_path), 'add', '--force', '.env'], check=True)
    monkeypatch.setattr(release_check, 'ROOT', tmp_path)
    assert release_check.check() == 1
    output = capsys.readouterr().out
    assert '.env: private/generated file' in output
    assert secret not in output


def test_release_rejects_token_without_disclosing_it(tmp_path, monkeypatch, capsys):
    subprocess.run(['git', 'init', '--quiet', str(tmp_path)], check=True)
    for name in release_check.REQUIRED:
        (tmp_path / name).write_text('Synthetic release document')
    (tmp_path / '.gitignore').write_text('.env\ndata/\ndocs/\n.private/\n.garminconnect/\nvendor/garmin_mcp/PATCHES.md\n')
    token = 'ghp_' + 'a' * 36
    (tmp_path / 'accidental.txt').write_text(token)
    monkeypatch.setattr(release_check, 'ROOT', tmp_path)
    assert release_check.check() == 1
    output = capsys.readouterr().out
    assert 'accidental.txt: GitHub token detected' in output
    assert token not in output


@pytest.mark.parametrize('private_path', [
    'credentials/garmin/unknown-token',
    'garmin-tokens/unknown-token',
    'garmin.control/disabled',
    'exports/activities.csv',
    'backups/archive.zip',
    'nowhere-live.json',
    'nowhere-race-results.csv',
    '.envrc',
    '.coverage',
    '.venv-extra/config',
    'oauth1_token.json.bak',
])
def test_force_added_private_artifacts_rejected(tmp_path, monkeypatch, capsys, private_path):
    subprocess.run(['git', 'init', '--quiet', str(tmp_path)], check=True)
    for name in release_check.REQUIRED:
        (tmp_path / name).write_text('Synthetic release document')
    (tmp_path / '.gitignore').write_text((ROOT / '.gitignore').read_text())
    artifact = tmp_path / private_path
    artifact.parent.mkdir(parents=True, exist_ok=True)
    artifact.write_text('synthetic-private-value')
    subprocess.run(['git', '-C', str(tmp_path), 'add', '--force', private_path], check=True)
    monkeypatch.setattr(release_check, 'ROOT', tmp_path)
    assert release_check.check() == 1
    output = capsys.readouterr().out
    assert f'{private_path}: private/generated file' in output
    assert 'synthetic-private-value' not in output
