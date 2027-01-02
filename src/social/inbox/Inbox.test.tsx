// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useMemo, useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as api from '../api.ts'
import Inbox from './Inbox.tsx'
import { InboxContext } from './useInbox.ts'

vi.mock('../api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  openRecipe: vi.fn(),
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
const removed = vi.fn()

/** The shell's shared inbox, with remove taking the card away as the real one does. */
function Harness({ cards: first }: { cards: api.InboxCard[] }) {
  const [cards, setCards] = useState(first)
  const inbox = useMemo(
    () => ({
      cards,
      unread: cards.length,
      refresh: async () => {},
      remove: (id: string) => {
        removed(id)
        setCards((now) => now.filter((c) => c.id !== id))
      },
    }),
    [cards],
  )
  return (
    <div className="social-app">
      <InboxContext value={inbox}>
        <Inbox />
      </InboxContext>
    </div>
  )
}

const mount = (cards: api.InboxCard[]) => render(<Harness cards={cards} />)
const card = (c: api.InboxCard) => screen.getByRole('button', { name: `Watch ${c.title} from ${c.from.name}` })
const queryCard = (c: api.InboxCard) => screen.queryByRole('button', { name: `Watch ${c.title} from ${c.from.name}` })
const status = () => screen.getByRole('status')
const viewer = (title: string) => screen.findByRole('dialog', { name: title })

beforeEach(() => {
  open.mockReset()
  removed.mockReset()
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
  expect(card(OATS).getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(card(OATS))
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

test('closing says it is gone, fades the card out, and moves focus to the next card', async () => {
  open.mockResolvedValue(recipe(OATS))
  mount([OATS, EGGS])
  fireEvent.click(card(OATS))
  await viewer('Overnight oats')
  vi.useFakeTimers()
  fireEvent.click(screen.getByRole('button', { name: 'Close recipe' }))
  expect(status().textContent).toBe("Recipe watched. It's gone now.")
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
  expect(status().textContent).toBe("Recipe watched. It's gone now.")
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
  expect(status().textContent).toBe("Recipe watched. It's gone now.")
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
  expect(dialog.textContent).toContain("This photo can't be shown here.")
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
