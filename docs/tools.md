# Tools and permissions

The [README](../README.md) lists the ten tools you get when you sign in with OAuth at `https://mcp.getgaldo.com/mcp`. This page has the permissions, and the tools that only work with an API key.

## Procedure tools

Read only, published procedures only, and the same for every caller. An OAuth connection gets all four. If the connection is limited to some containers, it reaches them only when its grant includes `procedures:workspace`.

| Tool | What it does | Scope |
|---|---|---|
| `procedure_list` | The workspace's published procedures, most recently seen first, optionally for one app. | `procedures:read` (or `memories:read` / `search:read` on keys and connections made before it) |
| `procedure_get` | One procedure's version history, and `steps[]`: each current step with where it is done when known (action, page shape, the control's role and name, or the field a change sets; never a value) and the conditions after it. | `procedures:read` (or `memories:read` / `search:read` on keys and connections made before it) |
| `procedure_ask` | "How do we do X here?", answered from published procedures with citations. `abstained: true` means none covers it. | `procedures:read` (or `memories:read` / `search:read` on keys and connections made before it) |
| `procedure_suggest` | "Which procedure am I in, and what's next?", from the page you are on and the buttons and fields you last used. Rules only, no model. `abstained: true` (with a reason) means it cannot tell. | `procedures:read` (or `memories:read` / `search:read` on keys and connections made before it) |

## Saved notes with an API key

An API key connection also gets these, on top of the six `memory_...` tools in the README:

| Tool | What it does |
|---|---|
| `memory_answer` | Question in, answer with citations out (`mode: "fast"` for a quicker one). |
| `memory_restore` | Undo a delete during its recovery window. |
| `document_add` | Add a document of up to 500,000 characters. Returns a `jobId`. |
| `job_status` | Follow that import: queued, processing, completed or failed. |

## Optional tools

These are API key only, and off by default. Each needs its scopes on the key, and the operator of the API has to set its flag. Until then the tool returns a `503 FEATURE_DISABLED` error that names the flag. Create or edit a key at <https://app.getgaldo.com/settings/api-keys>.

| Tool | What it does | Key scope(s) | API flag |
|---|---|---|---|
| `daily_brief` | Today's reminders, important dates, last-24h captures, follow-ups and meetings for one container. | `brief:read` | `MEMORY_API_BRIEF_ENABLED` |
| `memory_timeline` | One container as a time-ordered stream of memories, reminders, documents (and optional events). | `timeline:read` | `MEMORY_API_TIMELINE_ENABLED` |
| `people_list` | People the workspace remembers, with memory / open-reminder counts. | `people:read` | `MEMORY_API_PEOPLE_ENABLED` |
| `people_get` | One person by slug (contact details, important dates, aliases). | `people:read` | `MEMORY_API_PEOPLE_ENABLED` |
| `people_upsert` | Create a person, or update them when the slug already exists. | `people:write` | `MEMORY_API_PEOPLE_ENABLED` |
| `reminder_create` | A reminder with a due time, filed under a person or a container. | `reminders:write` | `MEMORY_API_PEOPLE_ENABLED` |
| `reminders_upcoming` | Overdue / due-today / upcoming reminders plus important dates, by local day. | `reminders:read` | `MEMORY_API_PEOPLE_ENABLED` |
| `reminder_complete` | Mark a reminder done. | `reminders:write` | `MEMORY_API_PEOPLE_ENABLED` |
| `meetings_upcoming` | Upcoming Google Calendar meetings with attendees resolved to people. | `meetings:read` | `MEMORY_API_MEETINGS_ENABLED` |
| `meeting_brief` | Pre-meeting brief: reader answer with citations, matched people, previous meetings. | `meetings:read` + `answer:read` | `MEMORY_API_MEETINGS_ENABLED` |
| `memory_merge` | Fold 2..20 duplicate memories into one survivor (idempotent on `mergeKey`). | `memories:write` + `memories:delete` | `MEMORY_API_INBOX_ENABLED` |

## Who decides what a connection can reach

- **OAuth:** the person signs in and chooses a workspace and containers. The server takes that scope from the access token. The model cannot set or change it.
- **API key on your own computer:** the container comes from the settings at startup. The model cannot change it either.

## Self-hosted with a local model

On a self-hosted install with a local model, `procedure_ask` and
`memory_answer` can take minutes. Set `GETMNEMO_MODEL_TIMEOUT_MS` to how long
the API's model may take per call (on a local model, the API's
`PROCEDURE_ASK_TIMEOUT_MS`, 290000). `procedure_ask` then waits that plus 5 s
and `memory_answer` at least that plus 5 s, at most 295 s. Unset, they keep
the 30 s and 90 s defaults. Your MCP client has its own per-call timeout
(often 60 s): raise it too, or it gives up first.
