import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SERVER_VERSION, toolsForPrincipal } from './server.js'

describe('server metadata', () => {
  it('advertises the package version', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
    expect(SERVER_VERSION).toBe(pkg.version)
    expect(SERVER_VERSION).toBe('0.4.0')
  })
})

describe('toolsForPrincipal', () => {
  it('lists every 0.4.0 core tool for API-key sessions', () => {
    const names = toolsForPrincipal('api_key').map((t) => t.name)
    for (const tool of [
      'memory_search',
      'memory_answer',
      'memory_add',
      'memory_update',
      'memory_get',
      'memory_delete',
      'memory_restore',
      'memory_list',
      'document_add',
      'job_status',
    ]) expect(names, tool).toContain(tool)
  })

  it('hides the bare-id routes from OAuth sessions (no container for the API to check against the grant)', () => {
    const names = toolsForPrincipal('oauth').map((t) => t.name)
    expect(names).not.toContain('memory_restore')
    expect(names).not.toContain('job_status')
    // Routes whose scopes a hosted OAuth grant never holds are hidden too.
    for (const tool of ['memory_answer', 'document_add', 'memory_timeline']) {
      expect(names, tool).not.toContain(tool)
    }
    expect(names).toHaveLength(10)
  })
})

describe('tool listing for directory clients', () => {
  const all = [...toolsForPrincipal('api_key'), ...toolsForPrincipal('oauth')]

  it('gives every tool a title and both safety hints', () => {
    for (const tool of all) {
      expect(tool.title, tool.name).toEqual(expect.any(String))
      expect(tool.annotations?.title, tool.name).toBe(tool.title)
      expect(typeof tool.annotations?.readOnlyHint, tool.name).toBe('boolean')
      expect(typeof tool.annotations?.destructiveHint, tool.name).toBe('boolean')
    }
  })

  it('marks reads read-only and deletes destructive', () => {
    const byName = new Map(all.map((t) => [t.name, t.annotations]))
    for (const name of ['procedure_list', 'procedure_get', 'procedure_ask', 'procedure_suggest', 'memory_search', 'memory_answer', 'memory_get', 'memory_list']) {
      expect(byName.get(name)?.readOnlyHint, name).toBe(true)
      expect(byName.get(name)?.destructiveHint, name).toBe(false)
    }
    for (const name of ['memory_delete', 'memory_update', 'memory_merge']) {
      expect(byName.get(name)?.readOnlyHint, name).toBe(false)
      expect(byName.get(name)?.destructiveHint, name).toBe(true)
    }
    for (const name of ['memory_add', 'document_add']) {
      expect(byName.get(name)?.readOnlyHint, name).toBe(false)
    }
  })

  it('keeps the former product name out of tool text', () => {
    for (const tool of all) expect(JSON.stringify(tool), tool.name).not.toMatch(/mnemo/i)
  })

  // Directory policy: a tool description says what the tool does and returns,
  // never how the model should behave or which other tool to pick.
  it('keeps model-behaviour instructions out of the tool descriptions Claude sees', () => {
    for (const tool of toolsForPrincipal('oauth')) {
      expect(tool.description, tool.name).not.toMatch(/\bprefer\b|do not guess|use (it |only )?when|instead\b/i)
    }
  })

  it('lists the procedure tools first', () => {
    expect(toolsForPrincipal('oauth').slice(0, 4).map((t) => t.name)).toEqual([
      'procedure_list',
      'procedure_get',
      'procedure_ask',
      'procedure_suggest',
    ])
  })
})
