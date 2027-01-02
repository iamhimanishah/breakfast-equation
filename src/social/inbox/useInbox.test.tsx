// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiError, getInbox, type InboxCard } from '../api.ts'
import { AuthContext, type Auth } from '../auth-context.ts'
import Shell from '../Shell.tsx'
import { useInbox } from './useInbox.ts'

vi.mock('../api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api.ts')>()),
  getInbox: vi.fn(),
}))

const ME = { id: 'u1', name: 'Maya', faceKey: null, onboarded: true, friendsCount: 1, requestCount: 0 }
const AUTH: Auth = { status: 'signed_in', me: ME, error: null, retry: vi.fn(), signedIn: vi.fn(), setMe: vi.fn(), signOut: vi.fn() }

const card = (id: string, name: string, title: string): InboxCard => ({ id, title, from: { id: `s-${id}`, name, faceKey: null }, sentAt: 1 })
const EGGS = card('r1', 'Ari', 'Eggs')
const HAM = card('r2', 'Bo', 'Ham')

let visibility: DocumentVisibilityState = 'visible'

/** What a page inside the shell sees of the inbox. */
function Probe() {
  const { cards, unread, remove } = useInbox()
  return (
    <>
      <p data-testid="unread">{unread}</p>
      <p data-testid="cards">{cards.map((c) => c.title).join(',')}</p>
      {cards.map((c) => (
        <button key={c.id} type="button" onClick={() => remove(c.id)}>
          Remove {c.title}
        </button>
      ))}
    </>
  )
}

async function mount() {
  render(
    <StrictMode>
      <AuthContext value={AUTH}>
        <MemoryRouter>
          <Routes>
            <Route element={<Shell />}>
              <Route index element={<Probe />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext>
    </StrictMode>,
  )
  await settle()
}

const settle = () => act(async () => {})
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const polls = () => vi.mocked(getInbox).mock.calls.length
const toasts = () => Array.from(document.querySelectorAll('.toasts li'), (li) => li.querySelector('p')!.textContent)
const unread = () => screen.getByTestId('unread').textContent

async function setVisibility(state: DocumentVisibilityState) {
  visibility = state
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
}

/** Each poll answers with the next of these, and the last one after that. */
function answers(...lists: (InboxCard[] | Error)[]) {
  let n = 0
  vi.mocked(getInbox).mockImplementation(async () => {
    const answer = lists[Math.min(n++, lists.length - 1)]
    if (answer instanceof Error) throw answer
    return answer
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  vi.mocked(getInbox).mockReset()
  answers([])
})

afterEach(() => {
  vi.useRealTimers()
})

test('polls every 30 s while visible, not while hidden, and once when it comes back', async () => {
  await mount()
  expect(polls()).toBe(1)
  await wait(30_000)
  expect(polls()).toBe(2)
  await wait(30_000)
  expect(polls()).toBe(3)
  await setVisibility('hidden')
  await wait(120_000)
  expect(polls()).toBe(3)
  await setVisibility('visible')
  expect(polls()).toBe(4)
  // Once, and then on the rhythm again, counted from the return.
  await wait(29_999)
  expect(polls()).toBe(4)
  await wait(1)
  expect(polls()).toBe(5)
})

test('does not poll while the page starts hidden', async () => {
  visibility = 'hidden'
  await mount()
  await wait(60_000)
  expect(polls()).toBe(0)
  await setVisibility('visible')
  expect(polls()).toBe(1)
})

test('keeps one request in flight at a time', async () => {
  vi.mocked(getInbox).mockImplementation(() => new Promise(() => {}))
  await mount()
  await wait(90_000)
  await setVisibility('hidden')
  await setVisibility('visible')
  expect(polls()).toBe(1)
})

test('the unread count is the number of cards', async () => {
  answers([HAM, EGGS])
  await mount()
  expect(unread()).toBe('2')
  expect(screen.getByTestId('cards').textContent).toBe('Ham,Eggs')
})

test('a new card shows one toast "<Name> sent you <title>" with the title in <bdi>; cards seen before do not', async () => {
  answers([EGGS], [HAM, EGGS])
  await mount()
  expect(toasts()).toEqual([])
  await wait(30_000)
  expect(toasts()).toEqual(['Bo sent you Ham'])
  expect(document.querySelector('.toasts bdi')!.textContent).toBe('Ham')
  // It closes by itself; the next polls see nothing new.
  await wait(30_000)
  await wait(30_000)
  expect(toasts()).toEqual([])
  expect(polls()).toBe(4)
})

test('a failed poll is silent and tried again at the next tick', async () => {
  answers([EGGS], new ApiError('network'), [HAM, EGGS])
  await mount()
  await wait(30_000)
  expect(toasts()).toEqual([])
  expect(unread()).toBe('1')
  await wait(30_000)
  expect(toasts()).toEqual(['Bo sent you Ham'])
  expect(unread()).toBe('2')
})

test('a return while a poll is on its way is owed one poll, right after it settles, then the rhythm again', async () => {
  let answer!: (cards: InboxCard[]) => void
  await mount()
  expect(polls()).toBe(1)
  vi.mocked(getInbox).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
  await wait(30_000)
  expect(polls()).toBe(2)
  await setVisibility('hidden')
  await setVisibility('visible')
  expect(polls()).toBe(2)
  await act(async () => answer([]))
  expect(polls()).toBe(3)
  await wait(1_000)
  expect(polls()).toBe(3)
  await wait(28_999)
  expect(polls()).toBe(3)
  await wait(1)
  expect(polls()).toBe(4)
})

test('a slow poll that settles while the page is hidden owes nothing', async () => {
  let answer!: (cards: InboxCard[]) => void
  await mount()
  vi.mocked(getInbox).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
  await wait(30_000)
  await setVisibility('hidden')
  await act(async () => answer([]))
  await wait(60_000)
  expect(polls()).toBe(2)
})

test('a 401 stops polling', async () => {
  answers(new ApiError('signed_out'))
  await mount()
  await wait(120_000)
  await setVisibility('hidden')
  await setVisibility('visible')
  expect(polls()).toBe(1)
})

test('a card that remove took away is gone, and never toasts again', async () => {
  answers([], [EGGS], [EGGS], [HAM, EGGS], [HAM, EGGS])
  await mount()
  await wait(30_000)
  expect(toasts()).toEqual(['Ari sent you Eggs'])
  fireEvent.click(screen.getByRole('button', { name: 'Remove Eggs' }))
  expect(unread()).toBe('0')
  // The server may still list it for a moment.
  await wait(30_000)
  expect(unread()).toBe('0')
  expect(screen.getByTestId('cards').textContent).toBe('')
  await wait(30_000)
  expect(screen.getByTestId('cards').textContent).toBe('Ham')
  expect(toasts().filter((t) => t === 'Ari sent you Eggs')).toHaveLength(0)
})

test('stops polling once the shell is gone', async () => {
  const { unmount } = render(
    <AuthContext value={AUTH}>
      <MemoryRouter>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<Probe />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext>,
  )
  await settle()
  unmount()
  await wait(90_000)
  expect(polls()).toBe(1)
})
