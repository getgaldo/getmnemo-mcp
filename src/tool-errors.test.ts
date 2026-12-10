import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createServer, toolsForPrincipal, type ServerOptions } from './server.js'

// Claude's connector review rejects a tool that fails with a generic error
// ("Internal Server Error", a bare 403). Every failure of every tool a Claude
// (OAuth) connection sees must say which tool, what went wrong and what to do.

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** Valid arguments for each of the ten tools an OAuth connection lists. */
const OAUTH_TOOL_ARGS: Readonly<Record<string, Record<string, unknown>>> = {
  procedure_list: {},
  procedure_get: { id: '3f1d1e1c-0000-4000-8000-000000000001' },
  procedure_ask: { q: 'How do we process a return?' },
  procedure_suggest: { url: 'https://acme.zendesk.com/agent/tickets/1', recentLabels: ['Save'] },
  memory_search: { query: 'refund policy' },
  memory_get: { id: 'm1' },
  memory_list: {},
  memory_add: { content: 'Refunds over $500 need a manager.' },
  memory_update: { id: 'm1', content: 'Refunds over $1000 need a manager.' },
  memory_delete: { id: 'm1' },
}

let closeHarness: (() => Promise<void>) | undefined

async function call(
  fetchImpl: FetchMock,
  name: string,
  args: Record<string, unknown> = OAUTH_TOOL_ARGS[name] ?? {},
  options: ServerOptions = { principal: 'oauth', grantScopes: ['procedures:read', 'memories:read', 'memories:write', 'memories:delete', 'search:read'] },
): Promise<{ text: string; isError: boolean }> {
  const server = createServer({ baseUrl: 'https://api.example.com', apiKey: 'a.b.c', workspaceId: 'ws', fetch: fetchImpl, timeoutMs: 50 }, options)
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  closeHarness = async () => {
    await client.close()
    await server.close()
  }
  const result = await client.callTool({ name, arguments: args })
  const content = result.content as Array<{ type: string; text?: string }>
  return { text: content[0]?.text ?? '', isError: result.isError === true }
}

afterEach(async () => {
  await closeHarness?.()
  closeHarness = undefined
})

describe('the ten tools a Claude connection lists', () => {
  it('are exactly these, each with a title', () => {
    const tools = toolsForPrincipal('oauth')
    expect(tools.map((t) => t.name).sort()).toEqual(Object.keys(OAUTH_TOOL_ARGS).sort())
    for (const tool of tools) expect(tool.title).toBeTruthy()
  })

  it('mark every write for confirmation (not read-only) and update/delete destructive', () => {
    const byName = new Map(toolsForPrincipal('oauth').map((t) => [t.name, t.annotations]))
    for (const name of ['memory_add', 'memory_update', 'memory_delete']) expect(byName.get(name)?.readOnlyHint).toBe(false)
    expect(byName.get('memory_update')?.destructiveHint).toBe(true)
    expect(byName.get('memory_delete')?.destructiveHint).toBe(true)
    for (const name of ['procedure_list', 'procedure_get', 'procedure_ask', 'procedure_suggest', 'memory_search', 'memory_get', 'memory_list']) {
      expect(byName.get(name)?.readOnlyHint).toBe(true)
    }
  })
})

describe('every failure names the tool and says what to do (sweep)', () => {
  const failures: Array<[string, () => Response | Promise<never>]> = [
    ['a 500', () => json({ statusCode: 500, message: 'Internal server error' }, 500)],
    ['a 502 with no body', () => new Response('', { status: 502, statusText: 'Bad Gateway' })],
    ['a bare 403', () => json({ statusCode: 403, message: 'Forbidden' }, 403)],
    ['a 401', () => json({ statusCode: 401, message: 'Unauthorized' }, 401)],
    ['a 429', () => json({ statusCode: 429, message: 'Too Many Requests' }, 429)],
    ['a 404', () => json({ statusCode: 404, message: 'Not Found' }, 404)],
    ['an unreachable API', () => Promise.reject(new TypeError('fetch failed'))],
  ]

  for (const tool of Object.keys(OAUTH_TOOL_ARGS)) {
    it.each(failures)(`${tool} on %s`, async (_what, failure) => {
      const { text, isError } = await call(vi.fn<typeof fetch>().mockImplementation(async () => failure()), tool)
      expect(isError).toBe(true)
      expect(text).toContain(tool)
      expect(text).not.toMatch(/^(Internal Server Error|Forbidden|Bad Request|Unknown error)\.?$/i)
      expect(text.length).toBeGreaterThan(40)
    })
  }

  it('says the API did not answer in time when it hangs', async () => {
    const hang = vi.fn<typeof fetch>().mockImplementation((_url, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))),
    )
    const { text } = await call(hang, 'memory_add')
    expect(text).toBe('memory_add: Galdo did not answer in time. If it was a save or change, check whether it went through before trying again; otherwise try again in a minute.')
  })
})

describe('role and scope refusals', () => {
  it('memory_list: an Editor or Member is told it needs an owner or admin role', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({
      statusCode: 403,
      code: 'MEMORY_READ_DENIED',
      role: 'developer',
      message: 'Only workspace owners and admins can read memories, documents, people, reminders, briefs, timelines and caller details. Procedures stay open to every member.',
    }, 403))
    const { text } = await call(fetchImpl, 'memory_list')
    expect(text).toBe('memory_list needs an Owner or Admin role in this Galdo workspace (your role is Editor): only owners and admins can read saved notes. Procedures stay open to every member (procedure_list, procedure_ask).')
  })

  it('memory_list: the same from an API that has no codes yet', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ statusCode: 403, message: 'Only workspace owners and admins can read memories, documents, people.' }, 403))
    expect((await call(fetchImpl, 'memory_list')).text).toMatch(/^memory_list needs an Owner or Admin role in this Galdo workspace: /)
  })

  it('memory_add: a Member is told the role it needs', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({
      statusCode: 403, code: 'INSUFFICIENT_SCOPE', missingScopes: ['memories:write'], role: 'viewer', requiredRole: 'developer',
      message: 'MCP token missing required scope(s): memories:write',
    }, 403))
    expect((await call(fetchImpl, 'memory_add')).text).toBe('memory_add needs the Editor role or higher in this Galdo workspace (your role is Member). Ask a workspace owner or admin to change your role.')
  })

  it('memory_delete: a permission never granted is named, with how to grant it', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({
      statusCode: 403, code: 'INSUFFICIENT_SCOPE', missingScopes: ['memories:delete'], message: 'MCP token missing required scope(s): memories:delete',
    }, 403))
    expect((await call(fetchImpl, 'memory_delete')).text).toBe(
      `memory_delete needs permission to "delete notes" (memories:delete), which this Galdo connection was not given. Disconnect Galdo in Claude's connector settings and connect it again, allowing that permission.`,
    )
  })

  it('memory_search: the missing scope is read from an older API message too', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ statusCode: 403, message: 'MCP token missing required scope(s): search:read' }, 403))
    expect((await call(fetchImpl, 'memory_search')).text).toContain('memory_search needs permission to "search your saved notes" (search:read)')
  })

  it.each(['procedure_list', 'procedure_get', 'procedure_ask', 'procedure_suggest'])(
    '%s needs procedures:read, refused before any API call when the grant lacks it',
    async (tool) => {
      const fetchImpl = vi.fn<typeof fetch>()
      const { text, isError } = await call(fetchImpl, tool, OAUTH_TOOL_ARGS[tool], { principal: 'oauth', grantScopes: ['memories:write'] })
      expect(isError).toBe(true)
      expect(text).toBe(`${tool} needs permission to "read your procedures" (procedures:read), which this Galdo connection was not given. Disconnect Galdo in Claude's connector settings and connect it again, allowing that permission.`)
      expect(fetchImpl).not.toHaveBeenCalled()
    },
  )

  it.each([['memories:read'], ['search:read']])('lets a procedure tool through on %s alone (an API from before procedures:read)', async (scope) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ items: [], nextCursor: null }, 200))
    const { isError } = await call(fetchImpl, 'procedure_list', {}, { principal: 'oauth', grantScopes: [scope] })
    expect(isError).toBe(false)
  })

  it('lets a procedure tool through when the grant holds procedures:read', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ items: [], nextCursor: null }, 200))
    const { isError } = await call(fetchImpl, 'procedure_list', {}, { principal: 'oauth', grantScopes: ['procedures:read'] })
    expect(isError).toBe(false)
  })
})

describe('other specific failures', () => {
  it('memory_get: a missing note says so', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ statusCode: 404, message: 'Memory not found' }, 404))
    expect((await call(fetchImpl, 'memory_get')).text).toMatch(/^memory_get: No saved note with that id in this workspace/)
  })

  it('a revoked connection is told to reconnect', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ statusCode: 401, message: 'MCP grant revoked' }, 401))
    expect((await call(fetchImpl, 'memory_search')).text).toBe(
      "memory_search: Galdo no longer accepts this connection's sign-in (it was disconnected or has expired). Reconnect Galdo in Claude's connector settings.",
    )
  })

  it('a 500 says it is temporary and to check a write before retrying', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ statusCode: 500, message: 'Internal server error' }, 500))
    expect((await call(fetchImpl, 'memory_update')).text).toMatch(/^memory_update: Galdo API error \(500\): Galdo could not complete this request right now\. If it was a save or change, check/)
  })
})

describe('more failure shapes', () => {
  const withBody = (status: number, body: Record<string, unknown>) => vi.fn<typeof fetch>().mockResolvedValue(json({ statusCode: status, ...body }, status))

  it('a container outside the grant, with and without `container`', async () => {
    const outside = { message: 'access_denied: requested container is outside this MCP grant' }
    expect((await call(withBody(403, outside), 'memory_search', { query: 'x', container: 'team:x' })).text).toMatch(/^memory_search: container 'team:x' is not one this Galdo connection may use/)
    expect((await call(withBody(403, outside), 'memory_search')).text).toMatch(/^memory_search: this request reaches outside the containers/)
  })

  it('a coded 403 that mentions a container is passed on, not called a container problem', async () => {
    const { text } = await call(withBody(403, { code: 'PROCEDURES_OUTSIDE_GRANT', message: 'This connection does not cover the procedures container.' }), 'memory_search', { query: 'x', container: 'team:x' })
    expect(text).toBe('memory_search was refused by Galdo (403 PROCEDURES_OUTSIDE_GRANT): This connection does not cover the procedures container.')
  })

  it('a write on a multi-container connection asks for `container`', async () => {
    const { text } = await call(withBody(400, { message: 'invalid_request: specify a target container via the X-Mnemo-Container header' }), 'memory_add')
    expect(text).toBe('memory_add: this connection covers several containers. Pass `container` to say which one (e.g. when saving a note).')
  })

  it.each([
    [409, { message: 'Memory is protected' }, 'memory_update: Memory is protected'],
    [413, { message: 'Payload Too Large' }, 'memory_add: the content is too large for Galdo to accept. Send less at once.'],
    [422, { message: 'content must be shorter' }, 'memory_add: Galdo could not accept these arguments (422): content must be shorter'],
  ])('a %s', async (status, body, expected) => {
    const tool = expected.split(':')[0] ?? ''
    expect((await call(withBody(status, body), tool)).text).toBe(expected)
  })

  it('reads the missing scope out of an older message ending in a full stop', async () => {
    const { text } = await call(withBody(403, { message: 'MCP token missing required scope(s): memories:write.' }), 'memory_add')
    expect(text).toContain('"add and change notes" (memories:write)')
  })

  it('tells an API-key session to fix its key, not to reconnect Claude', async () => {
    const { text } = await call(withBody(401, { message: 'Unauthorized' }), 'memory_search', { query: 'x' }, { principal: 'api_key' })
    expect(text).toBe("memory_search: Galdo no longer accepts this connection's sign-in (it was disconnected or has expired). Check that the Galdo API key is still valid (Settings → API keys).")
  })

  it('gives a personal tool the shared text when its own formatter has nothing special to say', async () => {
    const { text } = await call(withBody(401, { message: 'Unauthorized' }), 'people_list', {}, { principal: 'api_key' })
    expect(text).toMatch(/^people_list: Galdo no longer accepts this connection's sign-in/)
  })
})
