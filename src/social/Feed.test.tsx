// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as api from './api.ts'
import { AuthContext } from './auth-context.ts'
import { AppRoutes } from './SocialApp.tsx'

vi.mock('./api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  getFeed: vi.fn(),
}))

const ME: api.Me = { id: 'u1', name: 'Sam', faceKey: null, onboarded: true, friendsCount: 2, requestCount: 0 }
const ARI: api.Person = { id: 'f1', name: 'Ari', faceKey: 'k9' }
const BO: api.Person = { id: 'f2', name: 'Bo', faceKey: null }

let seq = 0
const item = (sender: api.Person, title: string, recipientCount: number, ago = 60_000): api.FeedItem => ({
  id: `i${++seq}`,
  sender,
  title,
  recipientCount,
  createdAt: Date.now() - ago,
})
const page = (items: api.FeedItem[], next: string | null = null): api.FeedPage => ({ items, next })

let visibility: DocumentVisibilityState = 'visible'

function setVisibility(state: DocumentVisibilityState) {
  visibility = state
  document.dispatchEvent(new Event('visibilitychange'))
}

function mount() {
  return render(
    <AuthContext value={{ status: 'signed_in', me: ME, error: null, retry: vi.fn(), signedIn: vi.fn(), setMe: vi.fn(), signOut: vi.fn() }}>
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>
    </AuthContext>,
  )
}

const feedList = () => screen.getByRole('list', { name: 'Feed' })
const rows = () => within(feedList()).getAllByRole('listitem')
const feed = vi.mocked(api.getFeed)

beforeEach(() => {
  feed.mockReset()
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
})

afterEach(() => {
  vi.useRealTimers()
})

test('rows name the sender, the title and how many friends got it', async () => {
  const own = item({ id: 'u1', name: 'Sam', faceKey: null }, 'Overnight oats', 3, 10_000)
  const one = item(ARI, 'Matcha chia pudding', 1, 5 * 60_000)
  const many = item(BO, '<b>Shakshuka</b>', 4, 2 * 3_600_000)
  feed.mockResolvedValue(page([own, one, many]))
  mount()
  await screen.findByRole('list', { name: 'Feed' })

  const text = rows().map((r) => r.textContent)
  expect(text).toEqual([
    'You shared Overnight oats with 3 friendsjust now',
    'Ari shared Matcha chia pudding with 1 friend5 min ago',
    'Bo shared <b>Shakshuka</b> with 4 friends2 h ago',
  ])
  // A title is text, never markup.
  expect(feedList().querySelector('b b')).toBeNull()

  const time = rows()[1]!.querySelector('time')!
  expect(time.getAttribute('dateTime')).toBe(new Date(one.createdAt).toISOString())
  expect(time.getAttribute('title')).toMatch(/\d{4}, \d{1,2}:\d{2}/)
  expect(feed).toHaveBeenCalledWith()
})

// Without it, a right-to-left override in a title turns the words after it around.
test('a title keeps its text direction to itself', async () => {
  feed.mockResolvedValue(page([item(ARI, 'Toast \u202Efor two', 1)]))
  mount()
  expect((await screen.findByText('Toast \u202Efor two')).tagName).toBe('BDI')
})

test('an empty feed shows the empty state', async () => {
  feed.mockResolvedValue(page([]))
  mount()
  expect(await screen.findByText('Nothing here yet. When friends share recipes, they show up here.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
})

test('Show more appends the next page, then goes away', async () => {
  const first = item(ARI, 'Oats', 2)
  const second = item(BO, 'Pancakes', 2, 2 * 86_400_000)
  feed.mockResolvedValueOnce(page([first], `${first.createdAt}.${first.id}`)).mockResolvedValueOnce(page([second]))
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Show more' }))

  await waitFor(() => expect(rows()).toHaveLength(2))
  expect(feed).toHaveBeenLastCalledWith(`${first.createdAt}.${first.id}`)
  expect(rows()[1]!.textContent).toContain('Pancakes')
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  // The button is gone, so focus moves to the first new row.
  expect(document.activeElement).toBe(rows()[1])
})

test('a failed Show more says so and keeps the button', async () => {
  const first = item(ARI, 'Oats', 2)
  feed.mockResolvedValueOnce(page([first], 'c1')).mockRejectedValueOnce(new api.ApiError('network'))
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Show more' }))
  expect(await screen.findByText("Can't reach Breakfast Equation. Check your connection and try again.")).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy()
  expect(rows()).toHaveLength(1)
})

test('the first load error shows Retry, and Retry loads the feed', async () => {
  feed.mockRejectedValueOnce(new api.ApiError('network')).mockResolvedValueOnce(page([item(ARI, 'Oats', 2)]))
  mount()
  expect(await screen.findByText("Can't reach Breakfast Equation. Check your connection and try again.")).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(rows()).toHaveLength(1))
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
})

test('a poll after 30 s with a new top item shows the pill, and pressing it shows the new item first', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const old = item(ARI, 'Oats', 2)
  feed.mockResolvedValue(page([old]))
  mount()
  await screen.findByRole('list', { name: 'Feed' })

  // Nothing new: no pill.
  await act(() => vi.advanceTimersByTimeAsync(30_000))
  expect(feed).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('button', { name: 'New items' })).toBeNull()

  const fresh = item(BO, 'Pancakes', 1, 0)
  feed.mockResolvedValue(page([fresh, old]))
  await act(() => vi.advanceTimersByTimeAsync(30_000))
  expect(feed).toHaveBeenCalledTimes(3)
  // The list does not jump while the pill waits.
  expect(rows()).toHaveLength(1)

  fireEvent.click(screen.getByRole('button', { name: 'New items' }))
  expect(rows()).toHaveLength(2)
  expect(rows()[0]!.textContent).toContain('Pancakes')
  expect(document.activeElement).toBe(rows()[0])
  expect(screen.queryByRole('button', { name: 'New items' })).toBeNull()
})

test('no poll runs while hidden, and one runs right away on becoming visible', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  feed.mockResolvedValue(page([item(ARI, 'Oats', 2)]))
  mount()
  await screen.findByRole('list', { name: 'Feed' })
  expect(feed).toHaveBeenCalledTimes(1)

  act(() => setVisibility('hidden'))
  await act(() => vi.advanceTimersByTimeAsync(120_000))
  expect(feed).toHaveBeenCalledTimes(1)

  await act(async () => setVisibility('visible'))
  expect(feed).toHaveBeenCalledTimes(2)
  await act(() => vi.advanceTimersByTimeAsync(30_000))
  expect(feed).toHaveBeenCalledTimes(3)
})

test('unmounting clears the timer', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  feed.mockResolvedValue(page([item(ARI, 'Oats', 2)]))
  const view = mount()
  await screen.findByRole('list', { name: 'Feed' })
  view.unmount()
  await act(() => vi.advanceTimersByTimeAsync(120_000))
  setVisibility('hidden')
  setVisibility('visible')
  expect(feed).toHaveBeenCalledTimes(1)
})

test('a failed poll shows no error and tries again next time', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const old = item(ARI, 'Oats', 2)
  feed.mockResolvedValueOnce(page([old])).mockRejectedValueOnce(new api.ApiError('network'))
  mount()
  await screen.findByRole('list', { name: 'Feed' })

  await act(() => vi.advanceTimersByTimeAsync(30_000))
  expect(feed).toHaveBeenCalledTimes(2)
  expect(screen.queryByText("Can't reach Breakfast Equation. Check your connection and try again.")).toBeNull()
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  expect(rows()).toHaveLength(1)

  feed.mockResolvedValueOnce(page([item(BO, 'Pancakes', 1, 0), old]))
  await act(() => vi.advanceTimersByTimeAsync(30_000))
  expect(feed).toHaveBeenCalledTimes(3)
  expect(screen.getByRole('button', { name: 'New items' })).toBeTruthy()
})

test.each([
  ['an empty first page', () => page([])],
  ['a first page with a different top item', () => page([item(BO, 'Pancakes', 1, 3 * 86_400_000)])],
])('the pill shows when the top item goes away: %s', async (_why, next) => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  feed.mockResolvedValue(page([item(ARI, 'Oats', 2)]))
  mount()
  await screen.findByRole('list', { name: 'Feed' })
  feed.mockResolvedValue(next())
  await act(() => vi.advanceTimersByTimeAsync(30_000))
  expect(screen.getByRole('button', { name: 'New items' })).toBeTruthy()
  expect(rows()[0]!.textContent).toContain('Oats')
})

test('New items that lead to an empty feed put focus on the Feed heading', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  feed.mockResolvedValue(page([item(ARI, 'Oats', 2)]))
  mount()
  await screen.findByRole('list', { name: 'Feed' })
  feed.mockResolvedValue(page([]))
  await act(() => vi.advanceTimersByTimeAsync(30_000))
  fireEvent.click(screen.getByRole('button', { name: 'New items' }))
  expect(screen.getByText('Nothing here yet. When friends share recipes, they show up here.')).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Feed' }))
})

test('a Show more reply that arrives after New items replaced the list is dropped', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const old = item(ARI, 'Oats', 2)
  let finishMore: (p: api.FeedPage) => void = () => {}
  feed.mockResolvedValueOnce(page([old], `${old.createdAt}.${old.id}`))
  mount()
  await screen.findByRole('list', { name: 'Feed' })

  feed.mockImplementationOnce(() => new Promise((resolve) => (finishMore = resolve)))
  fireEvent.click(screen.getByRole('button', { name: 'Show more' }))

  const fresh = item(BO, 'Pancakes', 1, 0)
  feed.mockResolvedValueOnce(page([fresh, old]))
  await act(() => vi.advanceTimersByTimeAsync(30_000))
  fireEvent.click(screen.getByRole('button', { name: 'New items' }))
  expect(rows().map((r) => r.textContent)).toEqual([expect.stringContaining('Pancakes'), expect.stringContaining('Oats')])

  await act(async () => finishMore(page([item(BO, 'Late waffles', 2, 5 * 86_400_000)])))
  expect(rows()).toHaveLength(2)
  expect(screen.queryByText(/Late waffles/)).toBeNull()
  expect(document.activeElement).toBe(rows()[0])
})
