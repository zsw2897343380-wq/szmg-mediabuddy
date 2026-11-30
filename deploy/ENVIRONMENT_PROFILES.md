# Environment profiles

The root `.env.example` remains the complete variable catalog. Its four sibling `*.example` files contain common runtime settings for local development, shared testing, staging, and production.

| File | Database | First Scene environment | Purpose |
| --- | --- | --- | --- |
| `.env-local.example` | SQLite | `test` | Local development |
| `.env-testing.example` | Isolated PostgreSQL | `prod` | Integration environment (current deployment setting) |
| `.env-staging.example` | Isolated PostgreSQL | `test` | Pre-production |
| `.env-prod.example` | PostgreSQL | `prod` | Production |

Octop does not select these files automatically. Explicit selection prevents a local command from accidentally connecting to production. The four templates also use separate `OCTOP_DATA` directories so Compose profiles do not share local state. Never commit a copied file containing real passwords or API keys.

## Docker Compose

Copy a profile to the gitignored Compose environment file, fill in its secrets and hosts, then recreate the container:

```powershell
Copy-Item .env-local.example .env-local
docker compose --env-file .env-local -f deploy/docker/docker-compose.yml up -d
```

Select another profile explicitly, such as `--env-file .env-testing`, and recreate the container when switching environments. Compose only injects variables listed in the service's `environment` section.

## Bare-metal service

Write the required keys to `$OCTOP_HOME/env`, which defaults to `~/.octop/env`, or inject them into the Octop process environment. Restart the service after a change.

## Kubernetes / Helm

Kubernetes does not read these `.env` files. Map the production profile as follows:

- `OCTOP_ADMIN_USERNAME` and `OCTOP_DEFAULT_PASSWORD` become `username` and `password` in Secret `octop-admin`.
- `OCTOP_DATABASE_NAME`, `OCTOP_DATABASE_USER`, and `OCTOP_DATABASE_PASSWORD` become `database`, `user`, and `password` in Secret `octop-pg`.
- `OCTOP_DATABASE_HOST` and `OCTOP_DATABASE_PORT` map to Helm values `database.host` and `database.port`. Also set `postgresql.enabled=false` for an external database.
- `OCTOP_DEFAULT_TIMEZONE` and `OCTOP_CORS_ORIGINS` map to `config.timezone` and `config.corsOrigins`.
- Inject `OCTOP_DYXZ_*` into the Octop Deployment runtime environment. Keep every replica consistent and perform a rolling restart after changes.

The production database must support `pgvector`. Octop applies schema migrations when it first connects to a new database. The administrator password must have at least eight characters with both letters and digits and must not be a common weak password. It creates the administrator only during initialization of a new database; changing it later does not reset an existing account.

## Test distinction

`.env-testing.example` describes a deployable test instance. It is not loaded by `uv run pytest`. Tests under `tests/live` continue to read the gitignored repository-root `.env`, keeping live-test credentials separate from service deployment settings.
