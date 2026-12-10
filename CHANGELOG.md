# Changelog

## Unreleased

### Changed
- **Tool descriptions say what each tool does and returns, nothing more.**
  The lines telling the model which tool to prefer, not to guess, or to write
  only when asked are gone from the tools a Claude connection sees (Claude's
  directory review). The write tools stay marked as changing data.
- **Procedure tools need `procedures:read`.** It is asked for first in the
  401 `WWW-Authenticate` scope and listed in the protected-resource metadata.
  Connections made before it existed keep working: the API treats their
  `memories:read` or `search:read` as `procedures:read`.
- **Every tool failure says what went wrong and what to do**, naming the tool:
  a role too low ("memory_list needs an Owner or Admin role"), a permission the
  connection was not given (and how to reconnect to grant it), a missing note,
  rate limiting, a timeout, an unreachable API. Never a bare 403 or 500.
- **`/.well-known/oauth-protected-resource/mcp`** serves the same metadata as
  the root path (RFC 9728 3.1).
- **Every tool has a title and safety hints** (`readOnlyHint`, `destructiveHint`,
  `idempotentHint`, `openWorldHint: false`), so clients can tell reads from
  writes and ask before deleting. Claude's connector directory requires them.
- **Tool text says Galdo.** Descriptions, the server name in the handshake
  (`galdo`) and error messages (`Galdo API error (...)`) no longer use the
  former name. Tool names are unchanged, so existing connections keep working.
- **Write tools run only when the user asks.** `memory_add`, `document_add`,
  `memory_update` and `memory_delete` descriptions no longer tell the model to
  save or search on its own.
- **Procedure tools are listed first**, with descriptions that say what they
  give the user.
- **Hosted OAuth sessions no longer list `memory_answer`, `document_add` or
  `memory_timeline`.** Their API routes need `answer:read`, `documents:write`
  and `timeline:read`, which a hosted OAuth grant never holds, so every call
  failed with 403. They stay available to API-key connections.
- **A server-side API failure (5xx) says it is temporary** and to try again,
  instead of passing on a bare status text.

### Security
- **zod 4.6.7** (zod 3.x carries a high advisory fixed only in 4.6.6+), vitest 4
  for development. Tool input schemas are unchanged. Two things a client may
  notice: the reason after `Invalid arguments: <field>:` is zod 4's wording
  (`Invalid input: expected string, received undefined` where zod 3 said
  `Required`), and document and procedure ids must be well-formed UUIDs
  (version and variant bits checked), which every id the API issues is.

### Fixed
- **HTTP transport: a failed token check no longer crashes the server.** When
  the API could not be reached, timed out or answered with something other
  than JSON, the rejection went unhandled and took the process (and every
  other client's request) down. It now answers `503` with `Retry-After: 5`.
  An API `429` or `5xx` on introspection is also `503` instead of
  `401 invalid_token`, so clients keep their token rather than signing in
  again. Any other failure in a request answers `500` and the server keeps
  running.

### Added
- **`procedure_suggest`**: which published procedure the caller is in, and its
  next step, from the page it is on (`url`) and the buttons and fields it last
  used (`recentLabels`). Rules only, no model (`POST /v1/procedures/suggest`).
  It abstains (`no_procedures`, `too_few_matches`, `ambiguous`) rather than guess.
  The URL's query and fragment are dropped before it is sent. Needs an API with
  `/v1/procedures/suggest`; an older one answers 404.
- **`procedure_get` documents `steps[]`**: each current step with where it is
  done when known (action, page shape, target, field; never a value) and the
  branches after it. This needs an API with that field; older APIs return the
  procedure without it.
- **`procedure_list`, `procedure_get` and `procedure_ask`**: the workspace's
  published procedures (`/v1/procedures`), for API-key and hosted OAuth
  sessions. Read only. A container-limited grant needs
  `procedures:workspace`.

## 0.4.0 — 2026-09-09

API-parity release: closes the gaps between the public Memory API and the MCP
surface that an agent actually hits. Every new request field is sent only when
set, so older API servers (which reject unknown properties) are unaffected.

### Added
- **`polarity` on `memory_add` and `memory_update`.** Writer-declared polarity
  beats the server's phrasing classifier — policy register ("No integrations
  before FY27") reads neutral to a heuristic. Tag hard constraints
  `"negative"` at write time so `memory_search { polarity: "negative" }` can
  pull them later. This completes the constraint loop that 0.3.2 opened on the
  read side.
- **`memory_answer`** — the cited-answer pipeline (`POST /v1/answer`):
  question in, synthesized answer + citations out, instead of raw chunks.
  Citations default ON (server-side); `mode: "fast"` answers in ~1-2s, default
  `"full"` runs the deep pipeline (with a 90s client budget instead of the
  default 30s).
- **`document_add` + `job_status`** — async document ingestion
  (`POST /v1/documents`, `GET /v1/jobs/{id}`): transcripts, pages, notes up to
  500,000 characters; extraction runs in the background, poll `job_status`
  until `completed`. Re-ingesting the same `customId` updates instead of
  duplicating.
- **`memory_restore`** — undo for `memory_delete` during the recovery window
  (`POST /v1/memories/{id}/restore`).

Bare-id routes are API-key sessions only: `memory_restore` and `job_status`
carry no container field for the API to check against an OAuth grant's
allowed set (the API denies MCP principals on restore outright; the jobs
route is workspace-keyed). Neither tool is listed to hosted-OAuth sessions,
and — because listing is discovery, not authorization — a direct `tools/call`
to them (or to any API-key-only personal tool) from an OAuth session is
refused before any API request is made.
- **`searchMode`, `excludeIds`, `mode` on `memory_search`** — search documents
  vs memories vs both, omit already-seen ids when paginating/deduplicating,
  and opt into the `precise` retrieval pipeline.

## 0.3.2 — 2026-09-05

### Added
- **`polarity` filter on `memory_search`.** Optional `"positive" | "negative" |
  "neutral"` param, mapped to `/v1/search`'s polarity filter. Server-side it
  restricts results to that polarity **with coverage**: matching-polarity
  memories in scope are returned even when the query never mentions them
  (stamped `metadata.polarityCoverage: true`). Use `polarity: "negative"` to
  pull the standing hard constraints before acting on a plan or proposal.
  The field is only sent when set, so older API servers (which reject unknown
  properties) are unaffected.

## 0.3.1 — 2026-09-04

Fixes found while integrating Mnemo into a real third-party project (AI-SHIPR).

### Fixed
- **`GETMNEMO_WORKSPACE_ID` is no longer required.** The API derives the tenant
  from the API key, and `x-workspace-id` was retired in SDK 0.5.1. The server now
  starts without it and only sends the header when a workspace is explicitly
  configured. Requiring it forced every integrator to hunt for an id the platform
  no longer needs.
- **The startup error names the variable that is actually missing.** It used to
  say "missing GETMNEMO_API_KEY and/or GETMNEMO_WORKSPACE_ID", which sends you to
  debug the wrong one.

### Added
- **`whoAmI()`** on the API client, backed by the new `GET /v1/whoami`. Resolves
  the workspace, key id/label and granted scopes from the key itself, so a
  workspace id never has to be configured by hand. Requires no scope.

### Notes
- `memory_timeline` previously failed with `403 Key missing required scope(s):
  timeline:read` for most keys. The root cause was in the API's default scope set
  (a standard key was missing read scopes a read-only key had) and is fixed
  there; it takes effect for keys minted after that API deploy.

All notable changes to `getmnemo-mcp` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.3.0] - 2026-09-02

### Added
- Personal-memory tools against Mnemo API v0.3.0: `daily_brief`, `memory_timeline`,
  `people_list`, `people_get`, `people_upsert`, `reminder_create`, `reminders_upcoming`,
  `reminder_complete`, `meetings_upcoming`, `meeting_brief`, `memory_merge`.
- Every new tool description names the API-key scope(s) it needs and the
  `MEMORY_API_*` deployment flag; `503 FEATURE_DISABLED` and `403` (missing scope /
  hosted-OAuth token) map to tool errors that say exactly that. Stable API error
  codes (`PERSON_NOT_FOUND`, `NOT_A_REMINDER`, `MERGE_PROTECTED`, ...) are surfaced
  verbatim; `MnemoApiError.code` exposes them programmatically.
- `people_upsert` composes `POST /v1/people` + `PATCH /v1/people/{slug}` (create, then
  update on `409 PERSON_EXISTS`; with an explicit `slug`, update then create on 404).
- `createServer(cfg, { principal })`: hosted OAuth sessions no longer list the
  API-key-only tools (the API denies MCP tokens on cross-container routes);
  `memory_timeline` stays available to them.
- `MnemoApiClient` methods for the new surface; `personal-types.ts` wire types
  re-exported from the package root.
- ESLint flat config (`typescript-eslint`, mirrors `getmnemo-js`) so `npm run lint` runs.

### Changed
- Server version advertised in the MCP handshake is now `0.3.0` (`SERVER_VERSION`,
  pinned to `package.json` by a test).

## [0.2.0]

- Per-call container targeting via `X-Mnemo-Container`; all/multi-container hosted
  OAuth grants; full scope set advertised in the `WWW-Authenticate` challenge.
