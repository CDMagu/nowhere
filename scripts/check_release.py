"""Check the Git publication manifest without reading ignored private files."""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PRIVATE_PARTS = {
    'data', 'docs', '.private', '.garminconnect', '.agents', '.codex',
    '.venv', '.venv-app', 'node_modules', 'test-results', 'playwright-report',
    '__pycache__', '.pytest_cache', '.idea', '.vscode',
    'credentials', 'garmin-tokens', 'garmin_credentials', 'exports', 'backups',
    'venv', '.mypy_cache', '.ruff_cache', '.hypothesis', '.tox', 'htmlcov', 'coverage',
}
PRIVATE_SUFFIXES = {'.sqlite', '.sqlite3', '.db', '.pem', '.key', '.p12', '.pfx', '.log', '.sarif'}
PATTERNS = (
    ('absolute personal home path', re.compile(r'/(?:Users|home)/[A-Za-z0-9_.-]+/|[A-Za-z]:\\Users\\[A-Za-z0-9_.-]+\\')),
    ('private key', re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----')),
    ('GitHub token', re.compile(r'\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,})\b')),
    ('embedded URL credential', re.compile(r'https?://[^\s/]+:[^\s/]+@')),
)
REQUIRED = ('README.md', 'SETUP.md', 'LICENSE', 'SECURITY.md', 'THIRD_PARTY_NOTICES.md')


def publication_paths() -> list[str]:
    result = subprocess.run(
        ['git', 'ls-files', '--cached', '--others', '--exclude-standard', '-z'],
        cwd=ROOT, check=True, capture_output=True,
    )
    return sorted(set(result.stdout.decode().rstrip('\0').split('\0')) - {''})


def check() -> int:
    problems: list[str] = []
    paths = publication_paths()
    for name in paths:
        path = Path(name)
        if (
            path.name in {'garmin_tokens.json', 'oauth1_token.json', 'oauth2_token.json', '.garminconnect_base64', '.envrc', '.netrc', '.pypirc'}
            or any(part.endswith(('.control', '.egg-info')) or part.startswith('.venv') for part in path.parts)
            or (path.name.startswith('nowhere-') and path.suffix in {'.csv', '.json'})
            or path.name == '.coverage' or path.name.startswith('.coverage.')
            or path.suffix in {'.bak', '.orig', '.swp', '.swo', '.pyo'} or path.name.endswith('~')
            or any(part in PRIVATE_PARTS for part in path.parts)
            or (path.name.startswith('.env') and name != '.env.example')
            or path.suffix.lower() in PRIVATE_SUFFIXES
            or '.sqlite' in path.name
            or name == 'vendor/garmin_mcp/PATCHES.md'
            or name.startswith('frontend/dist/')
        ):
            problems.append(f'{name}: private/generated file in publication manifest')
            continue
        absolute = ROOT / path
        if absolute.is_symlink():
            problems.append(f'{name}: symbolic links require manual publication review')
            continue
        if not absolute.is_file():
            problems.append(f'{name}: missing publication file')
            continue
        try:
            content = absolute.read_text(encoding='utf-8')
        except UnicodeDecodeError:
            problems.append(f'{name}: binary file requires manual privacy review')
            continue
        # These exact upstream examples and rejection-test values are synthetic.
        examples = {
            'vendor/garmin_mcp/README.md': ('/home/' + 'you/', '/Users/' + 'username/'),
            'backend/tests/test_security.py': ('https://' + 'user:secret@example.com/mcp',),
        }
        for example in examples.get(name, ()):
            content = content.replace(example, '<synthetic-example>')
        for label, pattern in PATTERNS:
            if pattern.search(content):
                problems.append(f'{name}: {label} detected (value withheld)')
    for name in REQUIRED:
        if name not in paths:
            problems.append(f'{name}: required release document missing')
    probes = ['.env', 'data/personal.sqlite3', 'data/garmin-tokens/oauth1_token.json',
              '.garminconnect/oauth2_token.json', 'docs/security-audit.md', '.private/release-pr.md',
              'vendor/garmin_mcp/PATCHES.md', 'credentials/garmin/garmin_tokens.json',
              'garmin-tokens/unknown-file', 'garmin.control/disabled',
              'exports/activity.csv', 'backups/archive.zip',
              'nowhere-live.json', 'nowhere-live.csv', 'nowhere-race-results.csv',
              'nowhere-analysis-live-start-end.csv', '.coverage', '.ruff_cache/state',
              '.venv-extra/config', '.envrc', 'oauth1_token.json.bak']
    for name in probes:
        ignored = subprocess.run(['git', 'check-ignore', '--quiet', '--no-index', name], cwd=ROOT)
        if ignored.returncode != 0:
            problems.append(f'{name}: private path is not ignored')
    if problems:
        print('\n'.join(problems))
        return 1
    print(f'Publication checks passed for {len(paths)} files; private paths are excluded.')
    print('Review screenshots, free-text fixtures and commit attribution before publishing.')
    return 0


if __name__ == '__main__':
    raise SystemExit(check())
