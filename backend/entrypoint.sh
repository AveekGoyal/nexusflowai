#!/bin/sh
set -e

# ── Auto-generate SECRET_KEY if not provided ────────────────────────────────
if [ -z "$SECRET_KEY" ]; then
    KEY_FILE="/app/data/secret_key"
    if [ -f "$KEY_FILE" ]; then
        export SECRET_KEY=$(cat "$KEY_FILE")
        echo "[entrypoint] Loaded SECRET_KEY from $KEY_FILE"
    else
        mkdir -p /app/data
        export SECRET_KEY=$(python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())")
        echo "$SECRET_KEY" > "$KEY_FILE"
        echo "[entrypoint] Generated new SECRET_KEY and saved to $KEY_FILE"
    fi
fi

# ── Wait for PostgreSQL to be ready ─────────────────────────────────────────
echo "[entrypoint] Waiting for PostgreSQL..."
until python -c "
import psycopg2, os, sys
try:
    psycopg2.connect(os.environ['DATABASE_URL'])
    sys.exit(0)
except Exception:
    sys.exit(1)
" 2>/dev/null; do
    sleep 1
done
echo "[entrypoint] PostgreSQL is ready."

# ── Run Alembic migrations ───────────────────────────────────────────────────
echo "[entrypoint] Running database migrations..."
alembic upgrade head
echo "[entrypoint] Migrations complete."

# ── Start the server ─────────────────────────────────────────────────────────
echo "[entrypoint] Starting Nexus Flow AI backend..."
exec uvicorn main:app --host 0.0.0.0 --port 8000
