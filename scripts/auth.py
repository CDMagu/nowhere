"""Authenticate into the exact token directory used by nowhere."""
import os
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
os.chdir(ROOT)
sys.path.insert(0, str(ROOT))
from backend.app import credentials

def main(cleanup_only=False):
    try:
        with credentials.lock():
            credentials.disable()
            credentials.remove_known(credentials.legacy_dir())
            shared = credentials.shared_copy()
            if shared.exists() or shared.is_symlink():
                print(f'Legacy token copy: {shared}. It may be shared with other Garmin tools.')
                answer = input('Delete this copy? [y/N]: ').strip().lower()
                if answer == 'y':
                    credentials.check_path(shared)
                    shared.unlink()
                    credentials.marker('legacy-retained').unlink(missing_ok=True)
                else:
                    print('Retained: Disconnect cannot remove this copy. Keep it out of backups and shared folders.')
                    credentials.marker('legacy-retained').touch(mode=0o600)
            credentials.marker('legacy-reviewed').touch(mode=0o600)
            if cleanup_only:
                print('Legacy cleanup finished. Garmin access stays disabled until you explicitly reconnect.')
                return 0
            tokens = credentials.token_dir()
            credentials.remove_known(tokens)
            credentials.prepare()
            print(f'Garmin tokens will be stored privately at: {tokens}')
            print('Keep this location out of shared folders and cloud backups. Tokens are not encrypted by the app.')
            auth_env = os.environ.copy()
            auth_env['PYTHONPATH'] = str(ROOT / 'vendor/garmin_mcp/src') + os.pathsep + auth_env.get('PYTHONPATH', '')
            result = subprocess.call([sys.executable, '-m', 'garmin_mcp.auth_cli', '--token-path', str(tokens), '--force-reauth', '--no-base64'], env=auth_env)
            credentials.prepare()
            if result == 0:
                credentials.enable()
            return result
    except (credentials.CredentialError, OSError, EOFError):
        print('Authentication or cleanup could not finish. Check the configured credential directory and its permissions.', file=sys.stderr)
        return 1

if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cleanup-legacy-only', action='store_true', help='Clean old copies without signing in or enabling access')
    args = parser.parse_args()
    raise SystemExit(main(cleanup_only=args.cleanup_legacy_only))
