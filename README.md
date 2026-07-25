# ScranQuest

ScranQuest is a private culinary atlas that chooses a country to explore and
keeps a personal journal of the meals that follow.

Version 2 removes the unreliable national-dish catalog from the core product.
A quest now chooses a destination; the explorer can follow a web search for
inspiration and records the actual dish as free text.

## Product principles

- A stable catalog of 195 conventional country destinations
- One active quest per user
- Manual meal logging without creating a fake quest
- Private, per-user histories and photos
- A quick phone flow with the active quest before the globe
- Optional ratings that do not default to five
- Local calendar dates without UTC day shifts

## Architecture

- React, TypeScript, and Vite for the interface
- A Cloudflare Worker for the same-origin API and static assets
- D1 for profiles, quests, experiences, and photo metadata
- R2 for private photos
- Private hosted sign-in, with Cloudflare Access available for direct deployments
- D3 Geo for the interactive globe

This is designed to fit inside Cloudflare's free allowances for a personal or
small friends-and-family deployment. See [HOSTING.md](HOSTING.md) for the
pricing comparison with GitHub Pages, Vercel, Supabase, and AWS.

## Local development

Requires Node.js 20 or newer and pnpm.

```powershell
pnpm install
Copy-Item .dev.vars.example .dev.vars
pnpm db:migrate:local
pnpm worker:dev
```

Open <http://127.0.0.1:8787>.

The local database, local object storage, build output, and `.dev.vars` are
ignored by Git.

## Verification

```powershell
pnpm check
```

The original Python API tests remain available while migration is in progress:

```powershell
python -m unittest discover -s tests -v
```

## Deploy

The primary hosted deployment uses the project settings in
`.openai/hosting.json`. The hosting platform provisions D1, R2, and private
sign-in, so account credentials and resource IDs do not live in this repository.

For a direct deployment to your own Cloudflare account, first replace the
placeholder database and Cloudflare Access values in `wrangler.jsonc`. The
condensed direct-deployment flow is:

```powershell
pnpm exec wrangler login
pnpm exec wrangler d1 create scranquest
pnpm exec wrangler r2 bucket create scranquest-photos
pnpm db:migrate:remote
pnpm deploy
```

Then protect the Worker with a Cloudflare Access policy and allow the intended
email addresses. Direct production requests fail closed when neither trusted
host identity nor Cloudflare Access is configured.
The full sequence and official references are in [HOSTING.md](HOSTING.md).

## Migrating the original local journal

The ignored `data/scranquest.db` file is not modified by the new application.
After signing into the hosted app, create a private migration bundle using the
hosted user ID. For the primary private deployment this is
`sites:` followed by the lowercase account email:

```powershell
python scripts/export_legacy.py `
  --user-id "sites:you@example.com" `
  --email "you@example.com" `
  --display-name "Your Name"
```

The generated `legacy-export/` directory contains personal data and is ignored
by Git. Apply its `import.sql` to D1, upload any files described by
`photos.json` to the matching R2 keys, verify the hosted journal, and then
delete the bundle.

## Original prototype

`server.py` and `static/` contain the original zero-dependency Python/SQLite
prototype. It is intentionally retained until hosted migration has been
verified; it should not be exposed directly to the internet.

```powershell
python server.py
```

The prototype remains available at <http://127.0.0.1:8765>.

Country boundaries come from the public-domain Natural Earth dataset. The map
is presentation data only; it no longer defines which destinations are part of
the quest catalog.
