FROM node:26-bookworm-slim AS frontend
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim-bookworm
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/requirements*.txt ./backend/
COPY vendor/ ./vendor/
RUN pip install --no-cache-dir -r backend/requirements-lock.txt
COPY backend/ ./backend/
COPY scripts/ ./scripts/
COPY --from=frontend /build/frontend/dist ./frontend/dist
ENV PYTHONDONTWRITEBYTECODE=1 APP_DATA_DIR=/app/data GARMINTOKENS=/app/credentials/garmin
ENTRYPOINT ["python", "scripts/container_entrypoint.py"]
EXPOSE 8000
CMD ["uvicorn", "backend.app.main:app", "--host", "0.0.0.0", "--port", "8000"]
