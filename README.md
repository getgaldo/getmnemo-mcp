# Galdo MCP server

Galdo automatically writes a step-by-step support guide while an agent solves a ticket. Nobody presses record.

This server connects Galdo to your AI tool. Ask how your team handles a case. Answers come from steps Galdo learned automatically, with the source.

- An admin picks the sites where Galdo captures automatically. Each person agrees in their own browser first.
- A lead approves each guide or SOP before the team sees it.

Read [one guide Galdo wrote automatically](https://getgaldo.com/sample-support-guide) from a demo ticket. More at <https://getgaldo.com>.

> Galdo was called Mnemo before. The package and its settings keep the old name (`getmnemo-mcp`, `GETMNEMO_...`), so existing setups keep working.

## Connect

You need a Galdo account. Reading your team's procedures from an AI tool is part of the [paid plans](https://getgaldo.com/pricing).

**Claude:** open Settings, then Connectors. Find Galdo in the directory and select Connect.

**Other tools:** if your client supports remote MCP servers with OAuth, add this address:

```text
https://mcp.getgaldo.com/mcp
```

Sign in to Galdo when asked. Pick the workspace, and the containers your AI tool may use. You need no API key for this.

The full guide, with what the AI tool can see and how to disconnect: <https://getgaldo.com/claude>.

## What you can ask

- How do we handle a refund request over $500?
- What are the steps to escalate a billing dispute?
- List our procedures for Zendesk.
- I'm on the ticket edit page and just clicked Merge. What's the next step?
- Save a note: we no longer offer phone support on weekends.

## Tools

In the tools, a published guide is called a procedure.

| Tool | What it does | Reads or changes data |
|---|---|---|
| `procedure_ask` | Answers how the team does a task, from published procedures only, with citations. Says so when no procedure covers it. | Reads |
| `procedure_list` | Lists the workspace's published procedures, optionally for one app. | Reads |
| `procedure_get` | Gets one procedure with its current steps and version history. | Reads |
| `procedure_suggest` | Works out which procedure step you are on from the page and the buttons you last used, and gives the next one. | Reads |
| `memory_search` | Searches the notes and documents saved in the workspace. | Reads |
| `memory_get` | Gets one saved note. | Reads |
| `memory_list` | Lists saved notes, newest first. | Reads |
| `memory_add` | Saves a short note you ask your AI tool to save. | Changes |
| `memory_update` | Replaces a saved note's content when you ask for a correction. | Changes |
| `memory_delete` | Deletes a saved note when you ask for it. | Changes |

Tools that change data are marked as such, so your AI tool can ask you first.

What a connection can do follows your role in the Galdo workspace. Procedure tools work for every member. Tools that read saved notes need an owner or admin. Tools that change notes need an editor role or above.

Connections with an API key get more tools. They are listed in [docs/tools.md](https://github.com/getgaldo/getmnemo-mcp/blob/main/docs/tools.md), with the permissions each tool needs.

## Run it on your own computer

For clients that only start local servers, there is the npm package. It signs in with an API key.

**Version 0.4.0 on npm does not have the four `procedure_...` tools yet.** To ask how your team handles a case, use the address above.

```bash
npx -y getmnemo-mcp
```

Example for Claude Desktop (`~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "galdo": {
      "command": "npx",
      "args": ["-y", "getmnemo-mcp"],
      "env": {
        "GETMNEMO_API_KEY": "your API key",
        "GETMNEMO_WORKSPACE_ID": "ws_...",
        "GETMNEMO_CONTAINER_TAG": "user:jane"
      }
    }
  }
}
```

Get an API key at <https://app.getgaldo.com/settings/api-keys>.

## Develop

```bash
npm install
cp .env.example .env   # fill in API-key/container values for stdio
npm run dev            # stdio
npm run dev:http       # Streamable HTTP on :8787
npm run build          # bundle to dist/
npm run lint && npm run typecheck && npm test
```

## Architecture

- **stdio** (`src/cli.ts`): one process per MCP client connection, env-configured.
- **Streamable HTTP** (`src/http.ts`): hosted transport for public OAuth sessions, with private API-key compatibility for trusted deployments.
- Both transports share `src/server.ts` (tool registration + dispatch), `src/personal-tools.ts` (personal-memory tools) and `src/api-client.ts` (typed REST wrapper).

The public hosted transport uses Galdo's OAuth 2.1 authorization server and
resource-bound tokens. Header-selected containers remain disabled by default;
they are only a private compatibility path for a trusted gateway.

The server deliberately does NOT depend on `getmnemo` (the JS SDK) so it can ship independently.

## License

MIT
