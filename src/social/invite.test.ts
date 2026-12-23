// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { hasInvite, rememberInvite, takeInvite } from './invite.ts'

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
})

test('remembers a code and gives it back once', () => {
  rememberInvite('abc')
  expect(sessionStorage.getItem('breakfast-equation:invite')).toBe('abc')
  expect(takeInvite()).toBe('abc')
  expect(takeInvite()).toBeUndefined()
  expect(hasInvite()).toBe(false)
})

test('hasInvite looks without using the code', () => {
  expect(hasInvite()).toBe(false)
  rememberInvite('abc')
  expect(hasInvite()).toBe(true)
  expect(takeInvite()).toBe('abc')
  expect(hasInvite()).toBe(false)
})

test('is undefined when nothing was remembered', () => {
  expect(takeInvite()).toBeUndefined()
  expect(hasInvite()).toBe(false)
})

test('ignores storage failures', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  expect(() => rememberInvite('abc')).not.toThrow()
  expect(takeInvite()).toBeUndefined()
  expect(hasInvite()).toBe(false)
})
