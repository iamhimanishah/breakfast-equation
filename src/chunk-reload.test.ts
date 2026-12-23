// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { reloadOnce } from './chunk-reload.ts'

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
})

test('reloads on the first failed chunk and lets the second one through', () => {
  const reload = vi.fn()
  const first = new Event('vite:preloadError', { cancelable: true })
  reloadOnce(first, reload)
  expect(reload).toHaveBeenCalledTimes(1)
  expect(first.defaultPrevented).toBe(true)

  const second = new Event('vite:preloadError', { cancelable: true })
  reloadOnce(second, reload)
  expect(reload).toHaveBeenCalledTimes(1)
  expect(second.defaultPrevented).toBe(false)
})

test('does not reload when storage is blocked, so it can never loop', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  const reload = vi.fn()
  const event = new Event('vite:preloadError', { cancelable: true })
  reloadOnce(event, reload)
  expect(reload).not.toHaveBeenCalled()
  expect(event.defaultPrevented).toBe(false)
})
