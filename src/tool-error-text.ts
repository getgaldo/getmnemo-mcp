/**
 * The text a tool call returns when it fails. Every failure names the tool,
 * says what went wrong in words a person can act on, and never comes back
 * as a bare "Internal Server Error" or "Forbidden": Claude's connector
 * directory rejects generic errors, and the model needs to know whether to
 * retry, ask the user to reconnect, or stop.
 *
 * The API marks its refusals with a `code` (INSUFFICIENT_SCOPE with
 * missingScopes and the role needed, MEMORY_READ_DENIED, ...). An API from
 * before those codes is recognised by its message, so the text stays right
 * across a deploy in either order.
 */

import { z } from 'zod'

import { MnemoApiError } from './api-client.js'
import { apiErrorText } from './api-error-text.js'

/** What each scope lets a connection do, as the consent page says it. */
const SCOPE_WORDS: Readonly<Record<string, string>> = {
  'procedures:read': 'read your procedures',
  'memories:read': 'read your saved notes',
  'search:read': 'search your saved notes',
  'memories:write': 'add and change notes',
  'memories:delete': 'delete notes',
}

/** Role names as the dashboard shows them. */
const ROLE_WORDS: Readonly<Record<string, string>> = {
  owner: 'Owner',
  admin: 'Admin',
  developer: 'Editor',
  viewer: 'Member',
  billing: 'Billing',
}

/** What to do about a missing permission or a refused sign-in: a Claude connection reconnects, an API key is changed. */
interface Advice { grant: string; signIn: string; retry: string }

const OAUTH_ADVICE: Advice = {
  grant: "Disconnect Galdo in Claude's connector settings and connect it again, allowing that permission.",
  signIn: "Reconnect Galdo in Claude's connector settings.",
  retry: "Try again; if it keeps failing, reconnect Galdo in Claude's connector settings.",
}

const API_KEY_ADVICE: Advice = {
  grant: 'Give the API key that scope in the Galdo dashboard (Settings → API keys), or use a key that has it.',
  signIn: 'Check that the Galdo API key is still valid (Settings → API keys).',
  retry: 'Try again; if it keeps failing, check the Galdo API key and the server configuration.',
}

function adviceFor(principal: 'api_key' | 'oauth' | undefined): Advice {
  return principal === 'api_key' ? API_KEY_ADVICE : OAUTH_ADVICE
}

function roleWord(role: unknown): string | undefined {
  return typeof role === 'string' ? (ROLE_WORDS[role] ?? role) : undefined
}

function scopeWords(scopes: readonly string[]): string {
  return scopes.map((scope) => `"${SCOPE_WORDS[scope] ?? scope}" (${scope})`).join(' and ')
}

function bodyField(err: MnemoApiError, key: string): unknown {
  return err.body && typeof err.body === 'object' ? (err.body as Record<string, unknown>)[key] : undefined
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/** "MCP token missing required scope(s): a, b" from an API without codes; only scope-shaped words. */
function scopesFromLegacyMessage(message: string): string[] {
  const match = /missing required scope\(s\):\s*(.+)$/i.exec(message)
  return match?.[1] ? match[1].split(/[,\s]+/).map((word) => word.replace(/\.$/, '')).filter((word) => /^[a-z_]+(?::[a-z_*]+)+$/.test(word)) : []
}

/** A role too low for the tool, or a permission this connection was never given. */
function scopeRefusal(tool: string, err: MnemoApiError, advice: Advice): string | undefined {
  const coded = bodyField(err, 'code') === 'INSUFFICIENT_SCOPE'
  const missing = coded ? stringList(bodyField(err, 'missingScopes')) : scopesFromLegacyMessage(err.message)
  if (!coded && missing.length === 0) return undefined
  const required = roleWord(bodyField(err, 'requiredRole'))
  if (required) {
    const current = roleWord(bodyField(err, 'role'))
    return `${tool} needs the ${required} role or higher in this Galdo workspace${current ? ` (your role is ${current})` : ''}. Ask a workspace owner or admin to change your role.`
  }
  if (missing.length === 0) return `${tool} needs a permission this Galdo connection was not given. ${advice.grant}`
  return `${tool} needs permission to ${scopeWords(missing)}, which this Galdo connection was not given. ${advice.grant}`
}

const MEMORY_READ_DENIED_TEXT = /only workspace owners and admins can read/i

/** A 403 for a container outside the connection's allowed set (the API has no code for it yet). */
const CONTAINER_REFUSAL = /outside this MCP grant|allowed set|container[^.]*(not allowed|not in|outside)/i

function forbiddenText(tool: string, err: MnemoApiError, container: string | undefined, advice: Advice): string {
  const scope = scopeRefusal(tool, err, advice)
  if (scope) return scope
  if (!tool.startsWith('procedure_') && (bodyField(err, 'code') === 'MEMORY_READ_DENIED' || MEMORY_READ_DENIED_TEXT.test(err.message))) {
    const current = roleWord(bodyField(err, 'role'))
    return `${tool} needs an Owner or Admin role in this Galdo workspace${current ? ` (your role is ${current})` : ''}: only owners and admins can read saved notes. Procedures stay open to every member (procedure_list, procedure_ask).`
  }
  if (err.code === undefined && CONTAINER_REFUSAL.test(err.message)) {
    return container
      ? `${tool}: container '${container}' is not one this Galdo connection may use. Leave out \`container\`, or reconnect Galdo and allow that container.`
      : `${tool}: this request reaches outside the containers this Galdo connection may use. Reconnect Galdo and allow the container it needs.`
  }
  if (bodyField(err, 'code') === 'NOT_AVAILABLE_TO_MCP_TOKENS') {
    return `${tool} is not available to Claude connections; it needs a Galdo API key.`
  }
  // A refusal with its own explanation (plan limits, the procedures container, SSO): pass it on, named.
  return `${tool} was refused by Galdo (403${err.code ? ` ${err.code}` : ''}): ${err.message}`
}

const NOT_FOUND: Readonly<Record<string, string>> = {
  memory_get: 'No saved note with that id in this workspace (it may have been deleted, or be in a container this connection cannot use).',
  memory_update: 'No saved note with that id in this workspace to update (it may have been deleted, or be in a container this connection cannot use).',
  memory_delete: 'No saved note with that id in this workspace (it may already be deleted).',
  procedure_get: 'No published procedure with that id. Use procedure_list to find one.',
}

function apiText(tool: string, err: MnemoApiError, container: string | undefined, advice: Advice): string {
  const code = err.code ? ` ${err.code}` : ''
  switch (true) {
    case err.status === 401:
      return `${tool}: Galdo no longer accepts this connection's sign-in (it was disconnected or has expired). ${advice.signIn}`
    case err.status === 403:
      return forbiddenText(tool, err, container, advice)
    case err.status === 404:
      return NOT_FOUND[tool] ? `${tool}: ${NOT_FOUND[tool]}` : `${tool}: Galdo could not find what was asked for (404${code}): ${err.message}`
    case err.status === 400 && container === undefined && /container/i.test(err.message):
      return `${tool}: this connection covers several containers. Pass \`container\` to say which one (e.g. when saving a note).`
    case err.status === 400 || err.status === 422:
      return `${tool}: Galdo could not accept these arguments (${err.status}${code}): ${err.message}`
    case err.status === 409:
      return `${tool}: ${err.message}`
    case err.status === 413:
      return `${tool}: the content is too large for Galdo to accept. Send less at once.`
    case err.status === 429:
      return `${tool}: Galdo is getting too many requests from this connection right now. Wait a minute, then try again.`
    case err.status >= 500:
      return `${tool}: ${apiErrorText(err)}`
    default:
      return `${tool}: Galdo answered ${err.status}${code}: ${err.message}`
  }
}

function isTimeout(err: unknown): boolean {
  return err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')
}

/** fetch() itself failed: DNS, refused connection, reset. */
function isNetworkFailure(err: unknown): boolean {
  return err instanceof TypeError && /fetch failed|network|ECONN|ENOTFOUND|socket/i.test(`${err.message} ${String(err.cause ?? '')}`)
}

/**
 * The tool-result text for any failure of `tool`. `apiText` lets a tool
 * family keep its own wording for an API error it knows better (the
 * personal tools' codes); it returns undefined to fall back to this one.
 */
export function toolErrorText(
  tool: string,
  err: unknown,
  options: { container?: string; principal?: 'api_key' | 'oauth'; apiText?: (err: MnemoApiError) => string | undefined } = {},
): string {
  const advice = adviceFor(options.principal)
  if (err instanceof MnemoApiError) return options.apiText?.(err) ?? apiText(tool, err, options.container, advice)
  if (err instanceof z.ZodError) {
    return `Invalid arguments for ${tool}: ${err.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`
  }
  if (isTimeout(err)) {
    return `${tool}: Galdo did not answer in time. If it was a save or change, check whether it went through before trying again; otherwise try again in a minute.`
  }
  if (isNetworkFailure(err)) {
    return `${tool}: the Galdo MCP server could not reach the Galdo API just now. Try again in a minute.`
  }
  const detail = err instanceof Error && err.message ? `: ${err.message}` : ''
  return `${tool} failed unexpectedly${detail}. ${advice.retry}`
}

/** The missing-scope text for a tool refused before any API call. */
export function missingScopeText(tool: string, scopes: readonly string[]): string {
  return `${tool} needs permission to ${scopeWords(scopes)}, which this Galdo connection was not given. ${OAUTH_ADVICE.grant}`
}
