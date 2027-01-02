// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useMemo, useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as api from '../api.ts'
import { AuthContext } from '../auth-context.ts'
import { pushToast } from '../toasts.ts'
import Inbox from './Inbox.tsx'
import { clearKept } from './kept.ts'
import { InboxContext } from './useInbox.ts'

vi.mock('../api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  openRecipe: vi.fn(),
}))
vi.mock('../toasts.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../toasts.ts')>()),
  pushToast: vi.fn(),
}))

const ARI: api.Person = { id: 'f1', name: 'Ari', faceKey: 'k9' }
const BO: api.Person = { id: 'f2', name: 'Bo', faceKey: null }
const OATS: api.InboxCard = { id: 'r1', title: 'Overnight oats', from: ARI, sentAt: 1 }
const EGGS: api.InboxCard = { id: 'r2', title: 'Shakshuka', from: BO, sentAt: 2 }

const recipe = (card: api.InboxCard, steps: api.OpenedStep[] = [{ text: 'Stir the oats', action: 'stir' }]): api.OpenedRecipe => ({
  title: card.title,
  from: card.from,
  steps,
  ingredients: [],
})

const open = vi.mocked(api.openRecipe)
const toast = vi.mocked(pushToast)
const removed = vi.fn()
const refreshed = vi.fn(async (_set: (cards: api.InboxCard[]) => void) => {})

const person = (id: string): api.Me => ({ id, name: id, faceKey: null, onboarded: true, friendsCount: 1, requestCount: 0 })
const auth = (id: string) => ({ status: 'signed_in' as const, me: person(id), error: null, retry: vi.fn(), signedIn: vi.fn(), setMe: vi.fn(), signOut: vi.fn() })

/** The shell's shared inbox, with remove taking the card away as the real one does. */
function Harness({ cards: first, me = 'u1' }: { cards: api.InboxCard[]; me?: string }) {
  const [cards, setCards] = useState(first)
  const inbox = useMemo(
    () => ({
      cards,
      unread: cards.length,
      refresh: () => refreshed(setCards),
      remove: (id: string) => {
        removed(id)
        setCards((now) => now.filter((c) => c.id !== id))
      },
    }),
    [cards],
  )
  return (
    <div className="social-app">
      <AuthContext value={auth(me)}>
        <InboxContext value={inbox}>
          <Inbox />
        </InboxContext>
      </AuthContext>
    </div>
  )
}

const mount = (cards: api.InboxCard[], me?: string) => render(<Harness cards={cards} me={me} />)
const card = (c: api.InboxCard) => screen.getByRole('button', { name: `Watch ${c.title} from ${c.from.name}` })
const queryCard = (c: api.InboxCard) => screen.queryByRole('button', { name: `Watch ${c.title} from ${c.from.name}` })
/** A card whose open is on its way: its name says so. */
const openingCard = (c: api.InboxCard) => screen.getByRole('button', { name: `Watch ${c.title} from ${c.from.name}, opening` })
const watchedToast = (c: api.InboxCard) => ['u1', { kind: 'watched', title: c.title, name: c.from.name }] as const
const status = () => screen.getByRole('status')
const viewer = (title: string) => screen.findByRole('dialog', { name: title })

beforeEach(() => {
  open.mockReset()
  toast.mockReset()
  removed.mockReset()
  refreshed.mockClear()
  clearKept()
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('sealed cards show the sender, the title and that it plays once, under one accessible name', () => {
  mount([OATS, EGGS])
  const oats = card(OATS)
  expect(oats.textContent).toContain('Ari')
  expect(oats.textContent).toContain('Overnight oats')
  expect(oats.textContent).toContain('Tap to watch. You can only watch once.')
  expect(oats.querySelector('img.head')?.getAttribute('src')).toBe(api.faceUrl(ARI.id, 'k9'))
  const title = oats.querySelector('bdi')
  expect(title?.textContent).toBe('Overnight oats')
  expect(title?.getAttribute('dir')).toBe('auto')
  // Bo has no face: the blueberry head.
  const eggs = card(EGGS)
  expect(eggs.textContent).toContain('Bo')
  expect(eggs.querySelector('img.head')).toBeNull()
  expect(eggs.querySelector('.head')).not.toBeNull()
})

test('a double tap opens the recipe once and plays it in the viewer', async () => {
  let answer!: (r: api.OpenedRecipe) => void
  open.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  mount([OATS, EGGS])
  fireEvent.click(card(OATS))
  expect(openingCard(OATS).getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(openingCard(OATS))
  expect(open).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledWith('r1')
  await act(async () => answer(recipe(OATS)))
  const dialog = await viewer('Overnight oats')
  expect(dialog.textContent).toContain('Stir the oats')
  expect(dialog.textContent).not.toContain("Doesn't use their watch")
  expect(removed).toHaveBeenCalledWith('r1')
})

test('an already watched recipe says so and its card goes', async () => {
  open.mockRejectedValue(new api.ApiError('gone'))
  mount([OATS, EGGS])
  fireEvent.click(card(OATS))
  await waitFor(() => expect(status().textContent).toBe('This recipe was already watched.'))
  expect(queryCard(OATS)).toBeNull()
  expect(removed).toHaveBeenCalledWith('r1')
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('any other failure keeps the card, says why, and can be tried again', async () => {
  open.mockRejectedValueOnce(new api.ApiError('network'))
  mount([OATS])
  fireEvent.click(card(OATS))
  await waitFor(() => expect(status().textContent).toBe(api.messageOf(new api.ApiError('network'))))
  expect(card(OATS).getAttribute('aria-disabled')).toBeNull()
  expect(removed).not.toHaveBeenCalled()
  open.mockResolvedValueOnce(recipe(OATS))
  fireEvent.click(card(OATS))
  await viewer('Overnight oats')
  expect(open).toHaveBeenCalledTimes(2)
})

test('closing says it is gone in a toast, fades the card out, and moves focus to the next card', async () => {
  open.mockResolvedValue(recipe(OATS))
  mount([OATS, EGGS])
  fireEvent.click(card(OATS))
  await viewer('Overnight oats')
  vi.useFakeTimers()
  fireEvent.click(screen.getByRole('button', { name: 'Close recipe' }))
  expect(toast).toHaveBeenCalledExactlyOnceWith(...watchedToast(OATS))
  // Said once, by the toast region, and not by the page as well.
  expect(status().textContent).toBe('')
  const fading = document.querySelector('.seal-fading')
  expect(fading?.textContent).toContain('Overnight oats')
  expect(document.activeElement).toBe(card(EGGS))
  act(() => vi.advanceTimersByTime(1000))
  expect(document.querySelector('.seal-fading')).toBeNull()
  expect(screen.queryByText('Overnight oats')).toBeNull()
  expect(document.activeElement).toBe(card(EGGS))
})

test('finishing the last card fades it out and moves focus to the page heading', async () => {
  open.mockResolvedValue(recipe(OATS))
  mount([OATS])
  fireEvent.click(card(OATS))
  await viewer('Overnight oats')
  vi.useFakeTimers()
  fireEvent.click(screen.getByRole('button', { name: 'Finish recipe' }))
  expect(toast).toHaveBeenCalledExactlyOnceWith(...watchedToast(OATS))
  expect(status().textContent).toBe('')
  expect(document.querySelector('.seal-fading')).not.toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Inbox' }))
  act(() => vi.advanceTimersByTime(1000))
  expect(document.querySelector('.seal')).toBeNull()
  expect(screen.getByText('All caught up')).toBeTruthy()
})

test('with reduced motion the card goes at once, without a fade', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  open.mockResolvedValue(recipe(OATS))
  mount([OATS, EGGS])
  fireEvent.click(card(OATS))
  await viewer('Overnight oats')
  fireEvent.click(screen.getByRole('button', { name: 'Close recipe' }))
  expect(toast).toHaveBeenCalledExactlyOnceWith(...watchedToast(OATS))
  expect(status().textContent).toBe('')
  expect(document.querySelector('.seal-fading')).toBeNull()
  expect(queryCard(OATS)).toBeNull()
  expect(document.activeElement).toBe(card(EGGS))
})

test('a step whose file is gone opens with its words and says the photo cannot be shown', async () => {
  open.mockResolvedValue(recipe(OATS, [{ text: 'Top with berries', action: 'serve', media: { url: null, type: 'image' } }]))
  mount([OATS])
  fireEvent.click(card(OATS))
  const dialog = await viewer('Overnight oats')
  expect(dialog.textContent).toContain('Top with berries')
  expect(dialog.textContent).toContain("This photo can't be shown.")
  expect(dialog.querySelector('.story-media img')).toBeNull()
})

test('an empty inbox keeps the empty state', () => {
  mount([])
  expect(screen.getByRole('heading', { level: 1, name: 'Inbox' })).toBeTruthy()
  expect(screen.getByText("Each recipe plays once. Then it's gone.")).toBeTruthy()
  expect(screen.getByRole('heading', { level: 2, name: 'All caught up' })).toBeTruthy()
  expect(screen.getByText('No recipes waiting.')).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
})

/** Taps the card, leaves the page while the open is on its way, then lets it settle. */
async function leaveMidOpen(settle: (answer: (r: api.OpenedRecipe) => void, fail: (e: unknown) => void) => void, cards = [OATS, EGGS]) {
  let answer!: (r: api.OpenedRecipe) => void
  let fail!: (e: unknown) => void
  open.mockReturnValue(new Promise((resolve, reject) => ((answer = resolve), (fail = reject))))
  const view = mount(cards)
  fireEvent.click(card(cards[0]))
  view.unmount()
  await act(async () => settle(answer, fail))
}

test('an open that finishes after leaving the page plays on return, and once', async () => {
  await leaveMidOpen((answer) => answer(recipe(OATS)))
  expect(removed).toHaveBeenCalledWith('r1')
  const back = mount([EGGS])
  await viewer('Overnight oats')
  toast.mockClear()
  fireEvent.click(screen.getByRole('button', { name: 'Close recipe' }))
  expect(toast).toHaveBeenCalledExactlyOnceWith(...watchedToast(OATS))
  expect(status().textContent).toBe('')
  await waitFor(() => expect(document.activeElement).toBe(card(EGGS)))
  back.unmount()
  mount([EGGS])
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(open).toHaveBeenCalledTimes(1)
})

test('a kept recipe that was the last card leaves focus on the heading once closed', async () => {
  await leaveMidOpen((answer) => answer(recipe(OATS)), [OATS])
  mount([])
  await viewer('Overnight oats')
  fireEvent.click(screen.getByRole('button', { name: 'Finish recipe' }))
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Inbox' })))
})

test('an open that finishes off the page tells the person with a toast of their own', async () => {
  await leaveMidOpen((answer) => answer(recipe(OATS)))
  expect(toast).toHaveBeenCalledTimes(1)
  expect(toast).toHaveBeenCalledWith('u1', { kind: 'ready', name: 'Ari', face: api.faceUrl(ARI.id, 'k9') })
})

test('an open that finishes on the page pushes no toast', async () => {
  open.mockResolvedValue(recipe(OATS))
  mount([OATS])
  fireEvent.click(card(OATS))
  await viewer('Overnight oats')
  expect(toast).not.toHaveBeenCalled()
})

test('a gone that settles off the page is said once on return, with no toast', async () => {
  await leaveMidOpen((_, fail) => fail(new api.ApiError('gone')))
  expect(toast).not.toHaveBeenCalled()
  expect(removed).toHaveBeenCalledWith('r1')
  const back = mount([EGGS])
  await waitFor(() => expect(status().textContent).toBe('This recipe was already watched.'))
  expect(screen.queryByRole('dialog')).toBeNull()
  back.unmount()
  mount([EGGS])
  expect(status().textContent).toBe('')
})

test('another failure that settles off the page is said once on return, and the card stays', async () => {
  await leaveMidOpen((_, fail) => fail(new api.ApiError('network')))
  expect(removed).not.toHaveBeenCalled()
  mount([OATS, EGGS])
  await waitFor(() => expect(status().textContent).toBe(api.messageOf(new api.ApiError('network'))))
  expect(card(OATS)).toBeTruthy()
})

test("another person's Inbox never gets the kept recipe, and it is thrown away", async () => {
  await leaveMidOpen((answer) => answer(recipe(OATS)))
  const other = mount([], 'u2')
  await act(async () => {})
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(status().textContent).toBe('')
  other.unmount()
  mount([EGGS], 'u1')
  await act(async () => {})
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('signing out drops the kept recipe', async () => {
  await leaveMidOpen((answer) => answer(recipe(OATS)))
  clearKept()
  mount([EGGS])
  await act(async () => {})
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('an open still on its way at sign-out is not kept', async () => {
  let answer!: (r: api.OpenedRecipe) => void
  open.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const view = mount([OATS])
  fireEvent.click(card(OATS))
  view.unmount()
  clearKept()
  await act(async () => answer(recipe(OATS)))
  mount([])
  await act(async () => {})
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a return while the open is on its way shows it busy, guards other cards, then plays it with no toast', async () => {
  let answer!: (r: api.OpenedRecipe) => void
  open.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const first = mount([OATS, EGGS])
  fireEvent.click(card(OATS))
  first.unmount()
  mount([OATS, EGGS])
  expect(openingCard(OATS).getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(card(EGGS))
  expect(open).toHaveBeenCalledTimes(1)
  await act(async () => answer(recipe(OATS)))
  await viewer('Overnight oats')
  expect(toast).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Close recipe' }))
  await waitFor(() => expect(document.activeElement).toBe(card(EGGS)))
})

test('the toast does not take focus, and names the recipe the page played', async () => {
  open.mockResolvedValue(recipe(OATS))
  mount([OATS, EGGS])
  fireEvent.click(card(OATS))
  await viewer('Overnight oats')
  fireEvent.click(screen.getByRole('button', { name: 'Close recipe' }))
  await waitFor(() => expect(document.activeElement).toBe(card(EGGS)))
  expect(toast).toHaveBeenCalledExactlyOnceWith(...watchedToast(OATS))
})

test('a card whose open is on its way says Opening, in its name too, and stays busy', async () => {
  let answer!: (r: api.OpenedRecipe) => void
  open.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  mount([OATS, EGGS])
  expect(card(OATS).textContent).not.toContain('Opening')
  fireEvent.click(card(OATS))
  const busy = openingCard(OATS)
  expect(busy.getAttribute('aria-disabled')).toBe('true')
  expect(busy.querySelector('.seal-opening')?.textContent).toBe('Opening')
  expect(card(EGGS).textContent).not.toContain('Opening')
  await act(async () => answer(recipe(OATS)))
  await viewer('Overnight oats')
  expect(document.querySelector('.seal-opening')).toBeNull()
})

test('Opening is still on the card after a return while the open is on its way', async () => {
  open.mockReturnValue(new Promise(() => {}))
  const first = mount([OATS, EGGS])
  fireEvent.click(card(OATS))
  first.unmount()
  mount([OATS, EGGS])
  expect(openingCard(OATS).querySelector('.seal-opening')?.textContent).toBe('Opening')
})

test('Opening pulses, except with reduced motion', async () => {
  open.mockReturnValue(new Promise(() => {}))
  const moving = mount([OATS])
  fireEvent.click(card(OATS))
  expect(document.querySelector('.seal-opening')?.classList.contains('seal-opening-pulse')).toBe(true)
  moving.unmount()
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  mount([OATS])
  expect(document.querySelector('.seal-opening')?.textContent).toBe('Opening')
  expect(document.querySelector('.seal-opening')?.classList.contains('seal-opening-pulse')).toBe(false)
})

test('an Opening card stays when the refresh on return no longer has it, until the open settles', async () => {
  let answer!: (r: api.OpenedRecipe) => void
  open.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const first = mount([OATS])
  fireEvent.click(card(OATS))
  first.unmount()
  // The server has already taken the recipe, so its list is empty.
  refreshed.mockImplementationOnce(async (set) => set([]))
  await act(async () => void mount([OATS]))
  expect(openingCard(OATS).querySelector('.seal-opening')?.textContent).toBe('Opening')
  expect(screen.queryByText('All caught up')).toBeNull()
  await act(async () => answer(recipe(OATS)))
  await viewer('Overnight oats')
  expect(document.querySelector('.seal-opening')).toBeNull()
})

test('a kept recipe played after a remount takes its card out of the new page too', async () => {
  let answer!: (r: api.OpenedRecipe) => void
  open.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const first = mount([OATS, EGGS])
  fireEvent.click(card(OATS))
  first.unmount()
  // A new Shell, whose first poll still had the card.
  mount([OATS, EGGS])
  await act(async () => answer(recipe(OATS)))
  await viewer('Overnight oats')
  vi.useFakeTimers()
  fireEvent.click(screen.getByRole('button', { name: 'Close recipe' }))
  act(() => vi.advanceTimersByTime(1000))
  expect(queryCard(OATS)).toBeNull()
  expect(card(EGGS)).toBeTruthy()
})

test('a gone after a remount takes its card out of the new page too', async () => {
  let fail!: (e: unknown) => void
  open.mockReturnValue(new Promise((_, reject) => (fail = reject)))
  const first = mount([OATS, EGGS])
  fireEvent.click(card(OATS))
  first.unmount()
  mount([OATS, EGGS])
  await act(async () => fail(new api.ApiError('gone')))
  await waitFor(() => expect(status().textContent).toBe('This recipe was already watched.'))
  expect(queryCard(OATS)).toBeNull()
})

test('opening the Inbox asks for the latest cards at once', () => {
  mount([OATS])
  expect(refreshed).toHaveBeenCalledTimes(1)
})
