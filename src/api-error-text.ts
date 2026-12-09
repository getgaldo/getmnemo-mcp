import type { MnemoApiError } from './api-client.js'

/**
 * Generic tool-error text for an API failure. A server-side failure (5xx)
 * says it is temporary and what to do (a write may already have happened,
 * so check before retrying it), rather than passing on a bare
 * "Internal Server Error"; anything else carries the API's own message.
 */
export function apiErrorText(err: MnemoApiError, code = ''): string {
  if (err.status >= 500) {
    return `Galdo API error (${err.status}${code}): Galdo could not complete this request right now. If it was a save or change, check whether it went through before trying again; otherwise try again in a minute. ${err.message}`.trimEnd()
  }
  return `Galdo API error (${err.status}${code}): ${err.message}`
}
