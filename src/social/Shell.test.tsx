// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate, type NavigateFunction } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ApiError, getFeed, getInbox, type InboxCard } from './api.ts'
import { AuthContext, type Auth } from './auth-context.ts'
import { clearKept, startOpen, watchKept } from './inbox/kept.ts'
import { takeInvite } from './invite.ts'
import { AppRoutes } from './SocialApp.tsx'
import { pushToast } from './toasts.ts'

vi.mock('./api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api.ts')>()),
  getFeed: vi.fn(async () => ({ items: [], next: null })),
  getInbox: vi.fn(async () => []),
}))

const cards = (n: number): InboxCard[] =>
  Array.from({ length: n }, (_, i) => ({ id: `r${i}`, title: `Recipe ${i}`, from: { id: 'u2', name: 'Ari', faceKey: null }, sentAt: i }))

const USER = { id: 'u1', name: 'Maya', faceKey: null, onboarded: true, friendsCount: 0, requestCount: 0 }

function fakeAuth(over: Partial<Auth> = {}): Auth {
  return {
    status: 'signed_in',
    me: USER,
    error: null,
    retry: vi.fn(),
    signedIn: vi.fn(),
    setMe: vi.fn(),
    signOut: vi.fn().mockResolvedValue(undefined),
    ...over,
  }
}

function mount(path: string, auth: Auth = fakeAuth()) {
  render(
    <AuthContext value={auth}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthContext>,
  )
  return auth
}

afterEach(() => {
  sessionStorage.clear()
  vi.unstubAllEnvs()
  vi.mocked(getInbox).mockReset().mockResolvedValue([])
})

test('signed in at /inbox shows the Inbox and marks its link as the current page', () => {
  mount('/inbox')
  expect(screen.getByRole('heading', { level: 1, name: 'Inbox' })).toBeTruthy()
  expect(screen.getByText('All caught up')).toBeTruthy()
  const nav = screen.getByRole('navigation', { name: 'Main' })
  expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe('Inbox')
  expect(screen.getByRole('link', { name: 'Feed' }).getAttribute('aria-current')).toBeNull()
  expect(screen.getByRole('main')).toBeTruthy()
})

test('clicking Friends shows the Friends page', async () => {
  mount('/')
  await userEvent.click(screen.getByRole('link', { name: 'Friends' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Friends' })).toBeTruthy()
  expect(screen.getByText('0 friends. Only friends can receive your recipes.')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Friends' }).getAttribute('aria-current')).toBe('page')
})

test('the Send link keeps its full name for screen readers', () => {
  mount('/send')
  expect(screen.getByRole('link', { name: 'Send a recipe' }).getAttribute('aria-current')).toBe('page')
  expect(screen.getByRole('heading', { level: 1, name: 'Send a recipe' })).toBeTruthy()
})

test('Profile shows the person name', () => {
  mount('/profile')
  expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeTruthy()
  expect(screen.getAllByText('Maya').length).toBeGreaterThan(0)
  expect(screen.getByRole('img', { name: 'Maya waving' })).toBeTruthy()
})

test('the Inbox badge is hidden while the count is 0', () => {
  mount('/')
  expect(screen.queryByText(/unread/)).toBeNull()
})

test('the Inbox badge shows the unread count, folded into the link name and hidden from screen readers', async () => {
  vi.mocked(getInbox).mockResolvedValue(cards(3))
  mount('/')
  const link = await screen.findByRole('link', { name: 'Inbox, 3 new' })
  const badge = link.querySelector('.badge')!
  expect(badge.textContent).toBe('3')
  expect(badge.getAttribute('aria-hidden')).toBe('true')
})

test('the Inbox badge keeps its name on the current page too', async () => {
  vi.mocked(getInbox).mockResolvedValue(cards(1))
  mount('/inbox')
  const link = await screen.findByRole('link', { name: 'Inbox, 1 new' })
  expect(link.getAttribute('aria-current')).toBe('page')
})

test('the Inbox badge shows 99+ above 99', async () => {
  vi.mocked(getInbox).mockResolvedValue(cards(100))
  mount('/')
  const link = await screen.findByRole('link', { name: 'Inbox, 100 new' })
  expect(link.querySelector('.badge')?.textContent).toBe('99+')
})

test('the Inbox badge shows 99 as it is', async () => {
  vi.mocked(getInbox).mockResolvedValue(cards(99))
  mount('/')
  const link = await screen.findByRole('link', { name: 'Inbox, 99 new' })
  expect(link.querySelector('.badge')?.textContent).toBe('99')
})

test('opening the Inbox asks for the latest cards at once, without a second request when it is the first poll', async () => {
  mount('/inbox')
  await act(async () => {})
  expect(getInbox).toHaveBeenCalledTimes(1)
  await userEvent.click(screen.getByRole('link', { name: 'Feed' }))
  expect(getInbox).toHaveBeenCalledTimes(1)
  await userEvent.click(screen.getByRole('link', { name: 'Inbox' }))
  await act(async () => {})
  expect(getInbox).toHaveBeenCalledTimes(2)
})

test('the toast region is rendered in the shell while empty', () => {
  mount('/')
  const region = document.querySelector('.toasts')
  expect(region?.getAttribute('aria-live')).toBe('polite')
  expect(region?.textContent).toBe('')
})

test("after a toast's link changes page, that page's heading keeps focus", async () => {
  mount('/')
  await act(async () => {})
  act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' }))
  // Focus comes into the toast from the Feed link, which is still there after the page changes.
  act(() => screen.getByRole('link', { name: 'Feed' }).focus())
  const view = screen.getByRole('link', { name: 'View in Inbox' })
  act(() => view.focus())
  await userEvent.click(view)
  await act(() => new Promise((done) => setTimeout(done, 20)))
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Inbox' }))
})

test('the Friends badge shows the request count with its own accessible name', () => {
  mount('/inbox', fakeAuth({ me: { ...USER, requestCount: 2 } }))
  const link = screen.getByRole('link', { name: 'Friends, 2 requests' })
  expect(link.querySelector('.badge')?.textContent).toBe('2')
})

test('one request reads in the singular', () => {
  mount('/inbox', fakeAuth({ me: { ...USER, requestCount: 1 } }))
  expect(screen.getByRole('link', { name: 'Friends, 1 request' })).toBeTruthy()
})

test('the Friends badge is hidden at 0 requests', () => {
  mount('/inbox')
  const link = screen.getByRole('link', { name: 'Friends' })
  expect(link.querySelector('.badge')).toBeNull()
})

test('Sign out calls signOut', async () => {
  const auth = mount('/')
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
  expect(auth.signOut).toHaveBeenCalledTimes(1)
})

test('a failed sign out shows the error near the button', async () => {
  mount('/', fakeAuth({ signOut: vi.fn().mockRejectedValue(new ApiError('network')) }))
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
  expect(
    await screen.findByText("Can't reach Breakfast Equation. Check your connection and try again."),
  ).toBeTruthy()
})

test('signed out at /invite/abc stores the code and shows the welcome', () => {
  mount('/invite/abc', fakeAuth({ status: 'signed_out', me: null }))
  expect(screen.getByRole('heading', { level: 1, name: 'Breakfast Equation' })).toBeTruthy()
  expect(screen.queryByRole('navigation')).toBeNull()
  expect(screen.getByText("You've been invited. Sign in with Google to join.")).toBeTruthy()
  expect(takeInvite()).toBe('abc')
})

test('signed out on any page shows the welcome', () => {
  mount('/friends', fakeAuth({ status: 'signed_out', me: null }))
  expect(screen.getByRole('heading', { level: 1, name: 'Breakfast Equation' })).toBeTruthy()
  expect(screen.queryByText("You've been invited. Sign in with Google to join.")).toBeNull()
  expect(takeInvite()).toBeUndefined()
})

test('an unknown path shows the Feed', async () => {
  mount('/nope/here')
  expect(screen.getByRole('heading', { level: 1, name: 'Feed' })).toBeTruthy()
  expect(await screen.findByText('Nothing here yet. When friends share recipes, they show up here.')).toBeTruthy()
  expect(getFeed).toHaveBeenCalled()
})

test('loading shows a quiet status', () => {
  mount('/', fakeAuth({ status: 'loading', me: null }))
  expect(screen.getByRole('status').textContent).toBe('Loading')
})

test('an error shows the sentence and a Retry button', async () => {
  const auth = mount('/', fakeAuth({ status: 'error', me: null, error: 'Something went wrong on our side. Try again.' }))
  expect(screen.getByText('Something went wrong on our side. Try again.')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(auth.retry).toHaveBeenCalledTimes(1)
})

test('the first render sets the title but leaves focus alone', () => {
  mount('/inbox')
  expect(document.title).toBe('Inbox · Breakfast Equation')
  expect(document.activeElement).toBe(document.body)
})

test('changing page moves focus to the new heading and updates the title', async () => {
  mount('/')
  expect(document.title).toBe('Feed · Breakfast Equation')
  await userEvent.click(screen.getByRole('link', { name: 'Send a recipe' }))
  const heading = screen.getByRole('heading', { level: 1, name: 'Send a recipe' })
  expect(document.activeElement).toBe(heading)
  expect(document.title).toBe('Send a recipe · Breakfast Equation')
  await userEvent.click(screen.getByRole('link', { name: 'Profile' }))
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Profile' }))
  expect(document.title).toBe('Profile · Breakfast Equation')
})

test('the sign-out live region is always rendered', () => {
  mount('/')
  const region = document.querySelector('.shell-error[aria-live="polite"]')
  expect(region).not.toBeNull()
  expect(region?.textContent).toBe('')
})

test.each(['signed_in', 'signed_out', 'loading', 'error'] as const)(
  'in dev, /dev/figures shows all 24 figures when %s',
  async (status) => {
    mount('/dev/figures', fakeAuth({ status }))
    expect(await screen.findAllByRole('img')).toHaveLength(24)
    expect(screen.getByRole('img', { name: 'wave, blueberry head' }).querySelector('img')).toBeNull()
    expect(screen.getByRole('img', { name: 'serve, photo head' }).querySelector('img')).not.toBeNull()
  },
)

test('the gallery toggle holds every figure still', async () => {
  mount('/dev/figures')
  await screen.findAllByRole('img')
  expect(document.querySelectorAll('animateTransform').length).toBeGreaterThan(0)
  await userEvent.click(screen.getByRole('checkbox', { name: 'Still poses' }))
  expect(document.querySelector('animateTransform')).toBeNull()
  expect(document.querySelectorAll('svg.fig-still')).toHaveLength(24)
})

test('a production build has no /dev/figures, so it redirects to the Feed', () => {
  vi.stubEnv('DEV', false)
  mount('/dev/figures')
  expect(screen.getByRole('heading', { level: 1, name: 'Feed' })).toBeTruthy()
  expect(screen.queryByRole('checkbox')).toBeNull()
})

describe('a recipe opened as the Inbox was left', () => {
  const CARD: InboxCard = { id: 'r9', title: 'Kept oats', from: { id: 'u2', name: 'Ari', faceKey: null }, sentAt: 1 }
  let go!: NavigateFunction
  function Nav() {
    go = useNavigate()
    return null
  }

  beforeEach(() => {
    clearKept()
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true
    }
    HTMLDialogElement.prototype.close = function () {
      if (!this.open) return
      this.open = false
      this.dispatchEvent(new Event('close'))
    }
  })

  test('survives a visit to the catch-all route, which unmounts the shell, and plays in the Inbox', async () => {
    render(
      <AuthContext value={fakeAuth()}>
        <MemoryRouter initialEntries={['/']}>
          <Nav />
          <AppRoutes />
        </MemoryRouter>
      </AuthContext>,
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Feed' })).toBeTruthy()
    startOpen(CARD, 'u1')({ recipe: { title: 'Kept oats', from: CARD.from, steps: [{ text: 'Stir', action: 'stir' }], ingredients: [] } })
    await act(async () => go('/no-such-page'))
    expect(screen.getByRole('heading', { level: 1, name: 'Feed' })).toBeTruthy()
    await act(async () => go('/inbox'))
    expect(await screen.findByRole('dialog', { name: 'Kept oats' })).toBeTruthy()
  })

  test('is still never given to another person', async () => {
    startOpen(CARD, 'u1')({ error: new ApiError('gone') })
    mount('/inbox', fakeAuth({ me: { ...USER, id: 'u3' } }))
    await act(async () => {})
    expect(screen.getByRole('status').textContent).toBe('')
    const take = vi.fn()
    watchKept('u1', take)()
    expect(take).not.toHaveBeenCalled()
  })
})
