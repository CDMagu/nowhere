"""Make the private data mount usable, then permanently drop root privileges."""
import os
import sys
from pathlib import Path

def main():
    os.umask(0o077)
    data = Path(os.environ.get('APP_DATA_DIR', '/app/data')).absolute()
    if data in {Path('/'), Path('/app')} or data.is_symlink():
        raise SystemExit('Use a dedicated, non-symlink APP_DATA_DIR.')
    credentials = Path(os.environ.get('GARMINTOKENS', '/app/credentials/garmin')).absolute().parent
    if credentials != Path('/app/credentials') or credentials == data or credentials.is_symlink():
        raise SystemExit('Use a dedicated credential mount outside the data mount.')
    data.mkdir(parents=True, exist_ok=True, mode=0o700)
    credentials.mkdir(parents=True, exist_ok=True, mode=0o700)
    owner = data.stat()
    uid = int(os.environ.get('APP_UID') or owner.st_uid or 1000)
    gid = int(os.environ.get('APP_GID') or owner.st_gid or 1000)
    if uid <= 0 or gid <= 0:
        raise SystemExit('The application must run with a non-root UID and GID.')
    if os.getuid() == 0:
        for mount in (data, credentials):
            for root, directories, files in os.walk(mount, followlinks=False):
                for path in [Path(root), *(Path(root) / name for name in files)]:
                    if path.is_symlink(): continue
                    if path.stat().st_uid == 0:
                        os.chown(path, uid, gid)
                    if path.stat().st_uid == uid:
                        path.chmod(0o700 if path.is_dir() else 0o600)
        os.setgroups([])
        os.setgid(gid)
        os.setuid(uid)
    if os.getuid() == 0:
        raise SystemExit('Refusing to run the application as root.')
    os.environ['HOME'] = '/tmp'
    os.execvp(sys.argv[1], sys.argv[1:])

if __name__ == '__main__':
    main()
