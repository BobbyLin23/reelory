# reelory

Reelory is a film and TV watch tracker. It uses React Router, Glisse and Arc on the web, and Hono, oRPC, Drizzle and Cloudflare D1 for its API.

## Getting Started

First, install the dependencies:

```bash
bun install
```

## Database Setup

The API uses Cloudflare D1. Apply the checked-in migrations to Wrangler’s local database before starting the API:

```bash
bun run --cwd apps/server wrangler d1 migrations apply DB --local
```

## Clerk Authentication Setup

- Follow the guide: [Clerk Quickstart](https://clerk.com/docs/react-router/getting-started/quickstart)
- Set `VITE_CLERK_PUBLISHABLE_KEY` in `apps/web/.env`
- Set `CLERK_SECRET_KEY` in `apps/web/.env` for Clerk server middleware
- Set `CLERK_SECRET_KEY` in `apps/server/.env` for server-side Clerk auth
- Set `CLERK_PUBLISHABLE_KEY` in `apps/server/.env` for Clerk backend middleware
- Set `VITE_SERVER_URL=http://localhost:3058` in `apps/web/.env` so the web app talks to the local server

Then, run the development server:

```bash
bun run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser to see the web application. The API is running at [http://localhost:3058](http://localhost:3058).

## TMDB caching

The browser reuses TMDB queries for 5 minutes for search, Discover feeds, and watch providers, or 15 minutes for other metadata. Inactive TMDB queries are kept in memory for up to 30 minutes. The cache is scoped to the current Clerk session and invalidated on metadata preference changes. Search still runs only on submit.

The API Worker reuses successful public TMDB responses in the existing `TMDB_CACHE` KV binding:

| Data                                  | KV lifetime |
| ------------------------------------- | ----------- |
| Discover and trending feeds           | 15 minutes  |
| Search (including empty results)      | 1 hour      |
| Watch-provider availability           | 6 hours     |
| Movie and TV details, season episodes | 1 day       |
| Credits, image metadata, genre lists  | 7 days      |

KV keys distinguish the parameters sent to TMDB, including page and locale where applicable. Keys over 512 bytes are hashed. Watch-provider data is stored once per title and media type and filtered to the requested region when read. Cache failures fall back to TMDB; upstream errors are not cached. KV stores neither credentials nor private app data such as lists, watch logs, or settings. Poster and backdrop files still use TMDB's image CDN directly.

## Production Deployment

Reelory deploys as two Cloudflare Workers: `reelory-web` serves the React Router app and `reelory-server` serves the oRPC API. `apps/server/wrangler.jsonc` binds the `reelory` D1 database and the `TMDB_CACHE` KV namespace. There is no deploy workflow; both workers are published manually with `wrangler deploy` from their app directories. Clerk reads its keys from Worker bindings at runtime, so changing Clerk instances means updating those bindings; only a changed API origin (`VITE_SERVER_URL`) needs a rebuild.

### Clerk production instance

The Clerk application has a development instance (`pk_test_`/`sk_test_` keys) and needs a separate production instance (`pk_live_`/`sk_live_`) bound to the public domain. Creating it copies the development settings, but note:

- Users do not copy over. A production instance starts empty, sessions issued by the development instance become invalid when the app switches keys, and every account gets a new user ID.
- SSO connections, integrations, and path settings are not copied. Development GitHub sign-in uses Clerk's shared OAuth credentials, so production needs its own GitHub OAuth app with the client ID and secret saved on the production instance.
- The production domain needs the DNS records Clerk lists on its Domains page: `clerk` and `accounts` CNAMEs, plus the mail records when Clerk sends email. Behind Cloudflare they must be "DNS only"; a proxied record fails Clerk's verification.

### Worker environment

Production needs these values. Local development keeps its `pk_test_` values in the ignored `.env` files and is unaffected.

| Worker           | Variable                                         | Notes                                                                        |
| ---------------- | ------------------------------------------------ | ---------------------------------------------------------------------------- |
| web (runtime)    | `VITE_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | `pk_live_…`/`sk_live_…`; Clerk checks the `VITE_` name first                 |
| server (runtime) | `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`      | Must be the same production pair as the web worker                           |
| web              | `VITE_SERVER_URL`                                | Deployed API origin, inlined at build                                        |
| server (runtime) | `CORS_ORIGIN`                                    | Comma-separated browser origins; defaults to the public origin and local dev |
| server (runtime) | `TMDB_API_KEY`                                   | Server only                                                                  |
| server (runtime) | `CLOUDFLARE_*`                                   | Only for `db:migrate`                                                        |

Keep secrets in `wrangler secret put` or the Cloudflare dashboard, never in source. Update the API worker's bindings first and the web worker's immediately after: the API starts rejecting development-instance tokens as soon as it has production keys, so signed-in requests fail until the web worker also serves production keys, while anonymous browsing keeps working. A mismatch between the two workers' Clerk keys breaks authentication even after cutover.

### Existing user data

Rows keyed by the development user ID (`library_entries`, `watch_entries`, `lists`, `user_preferences`) are invisible to the new production user. After the owner signs in to production, remap that data to the new user ID, replacing the placeholders with the two Clerk user IDs:

```sql
UPDATE library_entries SET user_id = :new WHERE user_id = :old;
UPDATE watch_entries SET user_id = :new WHERE user_id = :old;
UPDATE lists SET user_id = :new WHERE user_id = :old;
UPDATE user_preferences SET user_id = :new WHERE user_id = :old;
```

`list_items` follows its list through the list ID. Run it against the `reelory` D1 database, then confirm the counts moved with `SELECT user_id, count(*) FROM library_entries GROUP BY user_id`.

Rollback means setting both workers back to the `pk_test_`/`sk_test_` pair through the same bindings and moving any remapped rows back; the development instance and its users stay intact.

## UI Customization

The app uses [Glisse](https://glisse.kelvinzhang.ca) and [Arc](https://uiarc.dev). Global styles live in `apps/web/src/index.css`; Arc theme tokens live in `apps/web/src/components/arc/foundation.css`.

```bash
bunx shadcn@latest add @uiarc/badge -c apps/web
```

```tsx
import { Badge } from "@/components/arc/badge/badge";
```

See `AGENTS.md` for UI conventions.

## Environment Configuration

Each app owns its environment schema in `.env.schema`. Varlock generates `src/env.ts` during installation; run `bun run env:generate` after changing a schema. Commit schemas, and keep secrets in ignored env files or your deployment platform.

Import the generated `ENV` accessor in application code. Shared database and auth packages receive configuration or initialized clients from the application. See [Varlock's monorepo guide](https://varlock.dev/guides/monorepos/).

Bun's automatic env loading is disabled in `bunfig.toml`; the framework integration or server bootstrap loads Varlock. Node deployments must include Varlock and its dependencies alongside the app schema.

Run standalone Node/Bun tools that use Varlock from the owning app directory so they load that app's schema and env files. `env:generate` only generates TypeScript files; it does not initialize environment values in a subsequent command.

## Git Hooks and Formatting

- Run checks: `bun run check`

## Project Structure

```
reelory/
├── apps/
│   ├── web/         # Frontend application (React + React Router)
│   └── server/      # Backend API Worker (Hono, oRPC)
├── packages/
│   ├── api/         # API layer / business logic
│   └── db/          # Database schema & queries
```

## Available Scripts

- `bun run dev`: Start all applications in development mode
- `bun run build`: Build all applications
- `bun run dev:web`: Start only the web application
- `bun run dev:server`: Start only the server
- `bun run check-types`: Check TypeScript types across all apps
- `bun run db:push`: Push schema changes to database
- `bun run db:generate`: Generate database client/types
- `bun run db:migrate`: Run database migrations
- `bun run db:studio`: Open database studio UI
- `bun run check`: Run Vite+ format/lint checks and workspace TypeScript checks
- `bun run lint`: Run Vite+ lint checks
- `bun run format`: Run Vite+ formatting
- `bun run staged`: Run Vite+ checks against staged files
