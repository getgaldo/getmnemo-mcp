/**
 * Display title and behaviour hints for every tool (MCP `ToolAnnotations`).
 *
 * Clients use these to decide what needs the user's confirmation: Claude's
 * connector directory requires a `title` plus `readOnlyHint` and
 * `destructiveHint` on every tool. `openWorldHint` is false throughout: every
 * tool reads or writes this workspace's own data and nothing else.
 *
 * server.test.ts checks that every listed tool has an entry here.
 */

import type { Tool, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'

type Annotations = ToolAnnotations & {
  title: string
  readOnlyHint: boolean
  destructiveHint: boolean
  idempotentHint: boolean
  openWorldHint: false
}

const read = (title: string): Annotations => ({
  title,
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
})

const write = (title: string, opts: { destructive: boolean; idempotent: boolean }): Annotations => ({
  title,
  readOnlyHint: false,
  destructiveHint: opts.destructive,
  idempotentHint: opts.idempotent,
  openWorldHint: false,
})

export const TOOL_ANNOTATIONS: Readonly<Record<string, Annotations>> = {
  // Procedures
  procedure_list: read('List team procedures'),
  procedure_get: read('Get a procedure'),
  procedure_ask: read('Ask how the team does a task'),
  procedure_suggest: read('Find the current procedure step'),

  // Saved knowledge
  memory_search: read('Search saved knowledge'),
  memory_answer: read('Answer from saved knowledge'),
  memory_get: read('Get a saved note'),
  memory_list: read('List saved notes'),
  memory_add: write('Save a note', { destructive: false, idempotent: false }),
  document_add: write('Add a document', { destructive: false, idempotent: false }),
  // Overwrites the note's current content.
  memory_update: write('Update a saved note', { destructive: true, idempotent: true }),
  memory_delete: write('Delete a saved note', { destructive: true, idempotent: true }),
  memory_restore: write('Restore a deleted note', { destructive: false, idempotent: true }),
  job_status: read('Check a document import'),

  // Personal tools (API-key connections only, except memory_timeline)
  memory_timeline: read('Show a timeline of saved notes'),
  daily_brief: read("Today's brief"),
  people_list: read('List people'),
  people_get: read('Get a person'),
  // Updates an existing person's details when one matches.
  people_upsert: write('Save a person', { destructive: true, idempotent: true }),
  reminder_create: write('Create a reminder', { destructive: false, idempotent: false }),
  reminders_upcoming: read('List upcoming reminders'),
  reminder_complete: write('Complete a reminder', { destructive: false, idempotent: true }),
  meeting_brief: read('Brief for a meeting'),
  meetings_upcoming: read('List upcoming meetings'),
  // Folds notes into one and soft-deletes the rest; idempotent on mergeKey.
  memory_merge: write('Merge saved notes', { destructive: true, idempotent: true }),
}

/** The tool with its title (top-level and in annotations) and hints attached. */
export function annotate(tool: Tool): Tool {
  const annotations = TOOL_ANNOTATIONS[tool.name]
  if (!annotations) return tool
  return { ...tool, title: annotations.title, annotations }
}
