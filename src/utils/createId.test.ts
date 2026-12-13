import { describe, expect, it } from 'vitest'
import { createId, isUuid } from './createId'

describe('createId', () => {
  it('returns a UUID from getRandomValues when randomUUID is missing', () => {
    const cryptoApi = globalThis.crypto
    const original = cryptoApi.randomUUID
    Object.defineProperty(cryptoApi, 'randomUUID', { configurable: true, value: undefined })
    try {
      expect(isUuid(createId())).toBe(true)
    } finally {
      Object.defineProperty(cryptoApi, 'randomUUID', { configurable: true, value: original })
    }
  })

  it('recognizes a version-4 UUID', () => {
    expect(isUuid('579ec4f9-b937-4571-8662-f0c730803547')).toBe(true)
    expect(isUuid('id_1797000599283_48d4c8bd34bc5')).toBe(false)
  })
})
