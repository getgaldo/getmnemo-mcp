import { describe, expect, it } from 'vitest'
import { MnemoApiError } from './api-client.js'
import { apiErrorText } from './api-error-text.js'

describe('apiErrorText', () => {
  it('says a server failure is temporary and what to do', () => {
    expect(apiErrorText(new MnemoApiError('Internal Server Error', 500))).toBe(
      'Galdo API error (500): Galdo could not complete this request right now. If it was a save or change, check whether it went through before trying again; otherwise try again in a minute. Internal Server Error',
    )
  })

  it('passes a client error through with the API message', () => {
    expect(apiErrorText(new MnemoApiError('id must be a UUID', 400), ' BAD_ID')).toBe('Galdo API error (400 BAD_ID): id must be a UUID')
  })
})
