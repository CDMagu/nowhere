"""Private Garmin credential lifecycle. Never accept filesystem paths from HTTP."""
import os
import subprocess
import sys
from contextlib import contextmanager
from pathlib import Path

TOKEN_FILES = ('garmin_tokens.json', 'oauth1_token.json', 'oauth2_token.json')

class CredentialError(Exception):
    pass

class CredentialBusy(CredentialError):
    pass


def data_dir():
    return Path(os.getenv('APP_DATA_DIR', str(Path(__file__).resolve().parents[2] / 'data'))).expanduser().absolute()


def token_dir():
    configured = os.getenv('GARMINTOKENS', '').strip()
    if configured:
        path = Path(os.path.expandvars(configured)).expanduser().absolute()
    elif sys.platform == 'darwin':
        path = Path.home() / 'Library/Application Support/nowhere/garmin'
    elif os.name == 'nt':
        path = Path(os.environ['LOCALAPPDATA']) / 'nowhere/garmin'
    else:
        path = Path(os.getenv('XDG_DATA_HOME', str(Path.home() / '.local/share'))) / 'nowhere/garmin'
    path = private_storage_path(path)
    # The sibling directory holds locks and disconnect markers and must also
    # stay separate from fitness data before prepare() creates or chmods it.
    private_storage_path(path.with_name(path.name + '.control'))
    return path


def private_storage_path(path):
    # Reject symlinks before resolving: resolution would hide that traversal.
    check_path(path)
    canonical = path.resolve()
    fitness = data_dir().resolve()
    if (
        canonical == Path(canonical.anchor)
        or canonical == Path.home().resolve()
        or canonical == fitness
        or fitness in canonical.parents
        or canonical in fitness.parents
    ):
        raise CredentialError('Store Garmin credentials in dedicated directories that do not overlap APP_DATA_DIR. Remove the old GARMINTOKENS override and run scripts/auth.py again.')
    return canonical


def check_path(path):
    if any(p.is_symlink() or (hasattr(p, 'is_junction') and p.is_junction()) for p in (path, *path.parents)):
        raise CredentialError('Credential paths must not contain symbolic links.')


def control_dir():
    path = token_dir().with_name(token_dir().name + '.control')
    check_path(path)
    return path


def protect(path, directory=False):
    check_path(path)
    if os.name == 'nt':
        # Use the current user's SID, independent of localisation/account names.
        sid = subprocess.check_output(['whoami', '/user', '/fo', 'csv', '/nh'], text=True).strip().split(',')[-1].strip('"')
        reset = subprocess.run(['icacls', str(path), '/reset'], capture_output=True)
        if reset.returncode:
            raise CredentialError('Could not reset credential ACLs. Use a private Windows directory.')
        result = subprocess.run(['icacls', str(path), '/inheritance:r', '/grant:r',
                                 f'*{sid}:' + ('(OI)(CI)F' if directory else 'F'),
                                 '*S-1-5-18:' + ('(OI)(CI)F' if directory else 'F'),
                                 '*S-1-5-32-544:' + ('(OI)(CI)F' if directory else 'F')], capture_output=True)
        if result.returncode:
            raise CredentialError('Could not restrict credential permissions. Configure a private directory with Windows ACLs before retrying.')
    else:
        path.chmod(0o700 if directory else 0o600)


def prepare(include_tokens=True):
    for path in ((control_dir(), token_dir()) if include_tokens else (control_dir(),)):
        path.mkdir(parents=True, exist_ok=True, mode=0o700)
        protect(path, directory=True)
    if include_tokens:
        for path in token_dir().iterdir():
            check_path(path)
            if path.is_file():
                protect(path)


@contextmanager
def lock():
    prepare(include_tokens=False)
    path = control_dir() / 'operation.lock'
    check_path(path)
    with path.open('a+b') as handle:
        protect(path)
        # Windows locking needs at least one byte and a consistent offset.
        if path.stat().st_size == 0:
            handle.write(b'0'); handle.flush()
        handle.seek(0)
        try:
            if os.name == 'nt':
                import msvcrt
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise CredentialBusy('Another Garmin operation is running. Wait until it finishes.') from None
        try:
            yield
        finally:
            handle.seek(0)
            if os.name == 'nt':
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(handle, fcntl.LOCK_UN)


def marker(name):
    path = control_dir() / name
    check_path(path)
    return path


def disable():
    marker('disabled').touch(mode=0o600)


def enable():
    marker('disabled').unlink(missing_ok=True)


def legacy_dir():
    return data_dir() / 'garmin-tokens'


def remove_known(directory):
    check_path(directory)
    for name in TOKEN_FILES:
        path = directory / name
        check_path(path)
        if path.exists():
            if not path.is_file():
                raise CredentialError('Unexpected credential file type; manual cleanup is required.')
            path.unlink()


def legacy_pending():
    directory = legacy_dir()
    check_path(directory)
    return any((directory / name).exists() or (directory / name).is_symlink() for name in TOKEN_FILES)


def shared_copy():
    return Path(os.path.expandvars(os.getenv('GARMINTOKENS_BASE64', '~/.garminconnect_base64'))).expanduser().absolute()


def status():
    try:
        tokens = token_dir()
        shared = shared_copy()
        pending = legacy_pending() or ((shared.exists() or shared.is_symlink()) and not marker('legacy-reviewed').exists())
        return {'available': any((tokens / n).is_file() for n in TOKEN_FILES),
                'disabled': marker('disabled').exists(), 'cleanup_required': pending,
                'retained_legacy_copy': marker('legacy-retained').exists(),
                'remote': bool(os.getenv('GARMIN_MCP_URL', '').strip()), 'error': None}
    except (CredentialError, OSError):
        return {'available': False, 'disabled': True, 'cleanup_required': True,
                'retained_legacy_copy': False, 'remote': bool(os.getenv('GARMIN_MCP_URL', '').strip()),
                'error': 'Credential storage needs attention. Check configuration and run scripts/auth.py in the terminal.'}


def require_access():
    info = status()
    if info['disabled'] or info['cleanup_required']:
        raise CredentialError('Garmin access is disabled or legacy cleanup is required. Open Settings for reconnection instructions.')
    if not info['remote'] and not info['available']:
        raise CredentialError('Sign in to Garmin first using scripts/auth.py.')


def disconnect():
    disable()
    remove_known(token_dir())
    remove_known(legacy_dir())
    # Unknown files may contain credentials; never claim full deletion.
    if token_dir().exists() and any(token_dir().iterdir()):
        raise CredentialError('Access disabled, but unrecognised files remain in the credential directory. Remove them manually, then retry.')
