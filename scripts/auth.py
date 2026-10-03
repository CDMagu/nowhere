"""Authenticate into the exact token directory used by nowhere."""
import os
import shutil
import subprocess
import sys
from pathlib import Path
from dotenv import load_dotenv
ROOT = Path(__file__).resolve().parents[1]
os.umask(0o077)
env_file = ROOT / '.env'
if env_file.is_file() and not env_file.is_symlink():
    env_file.chmod(0o600)
load_dotenv(env_file)
command = shutil.which('garmin-mcp-auth')
if not command:
    sibling = Path(sys.executable).parent / ('garmin-mcp-auth.exe' if os.name == 'nt' else 'garmin-mcp-auth')
    if sibling.is_file():
        command = str(sibling)
if not command:
    sys.exit('Install backend/requirements-garmin.txt in your active Python environment first.')
tokens = Path(os.getenv('GARMINTOKENS', str(ROOT / 'data' / 'garmin-tokens'))).expanduser()
if not tokens.is_absolute():
    tokens = ROOT / tokens
tokens.mkdir(parents=True, exist_ok=True, mode=0o700)
tokens.chmod(0o700)
print('Authenticating Garmin for nowhere. Credentials are entered in this terminal only.')
try:
    result = subprocess.call([command, '--token-path', str(tokens.resolve())])
finally:
    for path in tokens.iterdir():
        if path.is_file() and not path.is_symlink():
            path.chmod(0o600)
raise SystemExit(result)
