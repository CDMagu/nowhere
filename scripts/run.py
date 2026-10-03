"""Launch the built web app from any working directory."""
import os
from pathlib import Path
import uvicorn
ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
import sys
sys.path.insert(0, str(ROOT))
if not (ROOT / 'frontend' / 'dist' / 'index.html').exists():
    raise SystemExit('Build the frontend first: cd frontend, then npm ci and npm run build.')
if __name__ == '__main__':
    uvicorn.run('backend.app.main:app', host='127.0.0.1', port=8000)
