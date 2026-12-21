# סל: רשימת הקניות של הבית

Next.js (PWA) + Supabase. UI in Hebrew, RTL.

## Run
    npm install
    npm run dev          # http://localhost:3000

## Tests
    npm test             # logic unit tests (Vitest)
    npx playwright test  # browser story tests against the real Supabase project (needs the e2e users)

Database tests live in `supabase/tests/*.sql` and run inside Postgres with `select * from tests.run_all();`.

## Layout
- `supabase/migrations` schema, row level security, all write functions
- `src/lib/logic.ts` pure rules (aisles, duplicates, permissions, wording)
- `src/lib/api.ts` data access, photo upload, offline queue
- `src/components` screens
