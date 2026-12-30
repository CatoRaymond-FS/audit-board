# audit-board

Small Express + PostgreSQL (`pg.Pool`) + `zod` + `helmet` vertical slice with a zero-bundler frontend and Request Inspector.

## Security & Data Hygiene
- Parameterized SQL queries (`$1`, `$2`) with explicit column projections
- Runtime schema validation (`zod`) + `10kb` JSON body cap
- PostgreSQL `23505` unique-slug conflict mapped to `409 Conflict` without leaking internal errors
- `helmet` headers and loopback-only default bind (`127.0.0.1`)

## Local Run & Test
Run `psql "$DATABASE_URL" -f sql/init.sql`, then `npm start` and `npm test`.
