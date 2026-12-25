import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'

import { resetPrewake } from '../api/prewake'
import { resetServiceStatus } from '../api/serviceStatus'
import { resetSnapshot } from '../api/snapshot'
import { server } from './server'

// jsdom has the element but not its methods: open and closed, without the
// browser's focus handling (the browser tests cover that).
HTMLDialogElement.prototype.showModal = function showModal() {
  this.open = true
}
HTMLDialogElement.prototype.close = function close() {
  if (!this.open) return
  this.open = false
  this.dispatchEvent(new Event('close'))
}

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  cleanup() // vitest runs without globals, so RTL cannot auto-register this
  server.resetHandlers()
  vi.unstubAllGlobals()
  // Module-level client state must not leak between tests.
  resetServiceStatus()
  resetSnapshot()
  resetPrewake()
})
afterAll(() => server.close())
