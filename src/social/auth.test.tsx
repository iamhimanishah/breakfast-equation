// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import * as api from './api.ts'
import { useAuth } from './auth-context.ts'
import { AuthProvider } from './auth.tsx'
import { clearKept, startOpen, watchKept } from './inbox/kept.ts'

vi.mock('./api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  getMe: vi.fn(),
  signOut: vi.fn(),
}))

const USER = { id: 'u1', name: 'Maya', faceKey: null, onboarded: true, friendsCount: 0, requestCount: 0 }
const NETWORK = "Can't reach Breakfast Equation. Check your connection and try again."

const mount = () => renderHook(() => useAuth(), { wrapper: AuthProvider })

beforeEach(() => {
  vi.mocked(api.getMe).mockReset().mockResolvedValue(USER)
  vi.mocked(api.signOut).mockReset().mockResolvedValue()
})

test('goes from loading to signed in, asking once', async () => {
  const { result } = mount()
  expect(result.current.status).toBe('loading')
  await waitFor(() => expect(result.current.status).toBe('signed_in'))
  expect(result.current.me).toEqual(USER)
  expect(result.current.error).toBeNull()
  expect(api.getMe).toHaveBeenCalledTimes(1)
})

test('is signed out when there is no session, and signedIn() signs in', async () => {
  vi.mocked(api.getMe).mockResolvedValue(null)
  const { result } = mount()
  await waitFor(() => expect(result.current.status).toBe('signed_out'))
  act(() => result.current.signedIn(USER))
  expect(result.current.status).toBe('signed_in')
  expect(result.current.me).toEqual(USER)
})

test('setMe() replaces the signed-in user', async () => {
  const { result } = mount()
  await waitFor(() => expect(result.current.status).toBe('signed_in'))
  const renamed = { ...USER, name: 'May' }
  act(() => result.current.setMe(renamed))
  expect(result.current.status).toBe('signed_in')
  expect(result.current.me).toEqual(renamed)
})

test('shows the sentence for a network error, and retry() asks again', async () => {
  vi.mocked(api.getMe).mockRejectedValueOnce(new api.ApiError('network'))
  const { result } = mount()
  await waitFor(() => expect(result.current.status).toBe('error'))
  expect(result.current.error).toBe(NETWORK)

  act(() => result.current.retry())
  expect(result.current.status).toBe('loading')
  expect(result.current.error).toBeNull()
  await waitFor(() => expect(result.current.status).toBe('signed_in'))
  expect(api.getMe).toHaveBeenCalledTimes(2)
})

test('signOut() calls the API and ends signed out', async () => {
  const { result } = mount()
  await waitFor(() => expect(result.current.status).toBe('signed_in'))
  await act(() => result.current.signOut())
  expect(api.signOut).toHaveBeenCalledTimes(1)
  expect(result.current.status).toBe('signed_out')
  expect(result.current.me).toBeNull()
})

test('stays signed in when the sign-out call fails', async () => {
  vi.mocked(api.signOut).mockRejectedValue(new api.ApiError('network'))
  const { result } = mount()
  await waitFor(() => expect(result.current.status).toBe('signed_in'))
  await act(() => expect(result.current.signOut()).rejects.toMatchObject({ code: 'network' }))
  expect(result.current.status).toBe('signed_in')
})

const CARD = { id: 'r1', title: 'Oats', from: { id: 'u2', name: 'Ari', faceKey: null }, sentAt: 1 }
const keepOne = () => startOpen(CARD, 'u1')({ recipe: { title: 'Oats', from: CARD.from, steps: [{ text: 'Stir', action: 'stir' }], ingredients: [] } })
const keptFor = (id: string) => {
  const take = vi.fn()
  watchKept(id, take)()
  return take
}

test('signOut() drops a recipe kept for the Inbox', async () => {
  clearKept()
  const { result } = mount()
  await waitFor(() => expect(result.current.status).toBe('signed_in'))
  keepOne()
  await act(() => result.current.signOut())
  expect(keptFor('u1')).not.toHaveBeenCalled()
})

test('a failed signOut() keeps it, as the person is still signed in', async () => {
  clearKept()
  vi.mocked(api.signOut).mockRejectedValueOnce(new api.ApiError('network'))
  const { result } = mount()
  await waitFor(() => expect(result.current.status).toBe('signed_in'))
  keepOne()
  await act(() => result.current.signOut().catch(() => {}))
  expect(keptFor('u1')).toHaveBeenCalledTimes(1)
})

test('finding no session on a retry drops it', async () => {
  clearKept()
  const { result } = mount()
  await waitFor(() => expect(result.current.status).toBe('signed_in'))
  keepOne()
  vi.mocked(api.getMe).mockResolvedValueOnce(null)
  act(() => result.current.retry())
  await waitFor(() => expect(result.current.status).toBe('signed_out'))
  expect(keptFor('u1')).not.toHaveBeenCalled()
})
