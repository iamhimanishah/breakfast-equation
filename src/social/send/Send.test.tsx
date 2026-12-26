// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useLayoutEffect } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Me } from '../api.ts'
import { AuthContext } from '../auth-context.ts'
import { AppRoutes } from '../SocialApp.tsx'
import { EXAMPLE } from './breakdown.ts'
import { useDraft, type Draft } from './useDraft.ts'

const ME: Me = { id: 'u1', name: 'Maya', faceKey: null, onboarded: true, friendsCount: 1, requestCount: 0 }
const KEY = 'be-send-draft:u1'

function mount(id = 'u1') {
  return render(
    <StrictMode>
      <AuthContext
        value={{ status: 'signed_in', me: { ...ME, id }, error: null, retry: vi.fn(), signedIn: vi.fn(), setMe: vi.fn(), signOut: vi.fn() }}
      >
        <MemoryRouter initialEntries={['/send']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext>
    </StrictMode>,
  )
}

const button = (name: string) => screen.getByRole('button', { name })
const absent = (name: string) => screen.queryByRole('button', { name }) === null
const titleField = () => screen.getByLabelText('Recipe title') as HTMLInputElement
const textField = () => screen.getByLabelText('Recipe') as HTMLTextAreaElement
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })
const heading = (name: string) => screen.getByRole('heading', { level: 2, name })
const rows = () => screen.queryAllByRole('group', { name: /^Ingredient \d+$/ })
const value = (row: HTMLElement, name: string) => (within(row).getByLabelText(name) as HTMLInputElement).value
const names = () => rows().map((row) => value(row, 'Name'))
const next = () => fireEvent.click(button('Next: ingredients'))
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null')

function toIngredients(text = '2 eggs\n1 cup milk\nWhisk the eggs.', title = 'Eggs') {
  type(titleField(), title)
  type(textField(), text)
  next()
}

beforeEach(() => {
  localStorage.clear()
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
  vi.restoreAllMocks()
})

describe('stage 1', () => {
  test('shows the four stages with the current one marked', () => {
    mount()
    expect(screen.getByRole('heading', { level: 1, name: 'Send a recipe' })).toBeTruthy()
    const items = within(screen.getByRole('list', { name: 'Progress' })).getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual(['1Recipe', '2Ingredients', '3Steps', '4Send to'])
    expect(items.map((li) => li.getAttribute('aria-current'))).toEqual(['step', null, null, null])
    expect(screen.getByText('Step 1 of 4')).toBeTruthy()
    expect(titleField().placeholder).toBe('What are you making?')
    expect(titleField().maxLength).toBe(80)
    expect(textField().placeholder).toBe('Paste a recipe here: ingredients first, then the method.')
    expect(textField().maxLength).toBe(-1)
  })

  test('Use example fills both fields, and is gone once there is text', async () => {
    mount()
    await userEvent.click(button('Use example'))
    expect(titleField().value).toBe('Avocado toast')
    expect(textField().value).toBe(EXAMPLE.text)
    expect(absent('Use example')).toBe(true)
    expect(document.activeElement).toBe(textField())
  })

  test('Next is blocked while the text is blank', () => {
    mount()
    type(textField(), '\u200B\u200B')
    expect(button('Use example')).toBeTruthy()
    expect(button('Next: ingredients').getAttribute('aria-disabled')).toBe('true')
    type(textField(), '  \n ')
    expect(button('Next: ingredients').getAttribute('aria-disabled')).toBe('true')
    next()
    expect(screen.getByText('Step 1 of 4')).toBeTruthy()
  })

  test('a text over 4,000 characters says so politely and blocks Next', () => {
    mount()
    type(textField(), `  ${'a'.repeat(4000)}  `)
    expect(screen.queryByText(/Recipes can be up to/)).toBeNull()
    type(textField(), 'a'.repeat(4312))
    const message = screen.getByText('Recipes can be up to 4,000 characters. This one is 4,312.')
    expect(message.getAttribute('aria-live')).toBe('polite')
    expect(textField().getAttribute('aria-describedby')).toBe(message.id)
    expect(textField().getAttribute('aria-invalid')).toBe('true')
    expect(button('Next: ingredients').getAttribute('aria-disabled')).toBe('true')
    next()
    expect(screen.getByText('Step 1 of 4')).toBeTruthy()
  })

  test('Next with an empty title fills it from the first line', () => {
    mount()
    type(textField(), 'My pancakes\n2 eggs\n1 cup milk')
    next()
    expect(heading('Ingredients for My pancakes')).toBeTruthy()
    expect(names()).toEqual(['eggs', 'milk'])
    fireEvent.click(button('Back'))
    expect(titleField().value).toBe('My pancakes')
    type(titleField(), '')
    next()
    expect(heading('Ingredients for My pancakes')).toBeTruthy()
  })
})

describe('stage 2', () => {
  test('rows come from the parser and can be edited', () => {
    mount()
    toIngredients()
    expect(screen.getByText('Step 2 of 4')).toBeTruthy()
    expect(screen.getByText('Fix anything that looks off. Add, remove or change quantities.')).toBeTruthy()
    expect(rows()).toHaveLength(2)
    const [eggs, milk] = rows()
    expect([value(eggs, 'Name'), value(eggs, 'Quantity'), value(eggs, 'Unit')]).toEqual(['eggs', '2', ''])
    expect([value(milk, 'Name'), value(milk, 'Quantity'), value(milk, 'Unit')]).toEqual(['milk', '1', 'cup'])
    expect(within(milk).getByLabelText('Name').getAttribute('maxlength')).toBe('80')
    expect(within(milk).getByLabelText('Quantity').getAttribute('maxlength')).toBe('20')
    expect(within(milk).getByLabelText('Unit').getAttribute('maxlength')).toBe('20')
    type(within(milk).getByLabelText('Name'), 'oat milk')
    type(within(milk).getByLabelText('Quantity'), '1.5')
    type(within(milk).getByLabelText('Unit'), 'cups')
    expect([value(milk, 'Name'), value(milk, 'Quantity'), value(milk, 'Unit')]).toEqual(['oat milk', '1.5', 'cups'])
  })

  test('adding and removing rows moves focus', async () => {
    mount()
    toIngredients()
    await userEvent.click(button('Add ingredient'))
    expect(rows()).toHaveLength(3)
    expect(document.activeElement).toBe(within(rows()[2]).getByLabelText('Name'))
    expect(within(rows()[2]).getByRole('button', { name: 'Remove ingredient 3' })).toBeTruthy()
    await userEvent.click(button('Remove eggs'))
    expect(names()).toEqual(['milk', ''])
    expect(document.activeElement).toBe(button('Remove milk'))
    await userEvent.click(button('Remove ingredient 2'))
    expect(document.activeElement).toBe(button('Add ingredient'))
    await userEvent.click(button('Remove milk'))
    expect(rows()).toHaveLength(0)
    expect(document.activeElement).toBe(button('Add ingredient'))
  })

  test('stops at 40 rows and says when more were found', () => {
    mount()
    toIngredients(Array.from({ length: 41 }, (_, i) => `${i + 1} g flour`).join('\n'))
    expect(rows()).toHaveLength(40)
    expect(screen.getByText('Only the first 40 ingredients fit.').getAttribute('aria-live')).toBe('polite')
    expect(button('Add ingredient').getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(button('Add ingredient'))
    expect(rows()).toHaveLength(40)
  })

  test('at 40 rows says why no more can be added', () => {
    mount()
    toIngredients(Array.from({ length: 39 }, (_, i) => `${i + 1} g flour`).join('\n'))
    const region = document.querySelector('.ing-list + [aria-live="polite"]')!
    expect(region.textContent).toBe('')
    fireEvent.click(button('Add ingredient'))
    expect(region.textContent).toBe('A recipe can have up to 40 ingredients.')
    fireEvent.click(button('Remove ingredient 40'))
    expect(region.textContent).toBe('')
  })

  // Under another title the first line is no title line but a 41st ingredient.
  test('a new title is no reason to say that more were found', () => {
    mount()
    toIngredients(`porridge\n${'1 g flour\n'.repeat(40)}\nMethod\nStir.`, '')
    fireEvent.click(button('Back'))
    type(titleField(), 'Brunch')
    next()
    expect(rows()).toHaveLength(40)
    expect(screen.queryByText('Only the first 40 ingredients fit.')).toBeNull()
  })

  test('says nothing about the limit while the list is short', () => {
    mount()
    toIngredients(Array.from({ length: 41 }, (_, i) => `${i + 1} g flour`).join('\n'))
    fireEvent.click(within(rows()[39]).getByRole('button'))
    expect(screen.queryByText(/40 ingredients/)).toBeNull()
  })

  test('says nothing about the limit when every ingredient fits', () => {
    mount()
    toIngredients()
    expect(screen.queryByText('Only the first 40 ingredients fit.')).toBeNull()
  })

  test('changing stage moves focus to the new heading', () => {
    mount()
    toIngredients()
    expect(document.activeElement).toBe(heading('Ingredients for Eggs'))
    fireEvent.click(button('Back'))
    expect(document.activeElement).toBe(heading('Recipe'))
    next()
    fireEvent.click(button('Break it down'))
    expect(document.activeElement).toBe(heading('Your 1 step'))
  })

  test('Break it down makes the steps once for a text', () => {
    mount()
    toIngredients('My pancakes\n2 eggs\nWhisk the eggs.\nFry them.', '')
    fireEvent.click(button('Break it down'))
    expect(heading('Your 2 steps')).toBeTruthy()
    expect(screen.getByText('Step 3 of 4')).toBeTruthy()
    act(() => void window.dispatchEvent(new Event('pagehide')))
    const first = stored().steps
    expect(first.map((s: { text: string }) => s.text)).toEqual(['Whisk the eggs', 'Fry them'])
    expect(stored().stepsFrom).toEqual({ text: stored().text, title: 'My pancakes' })
    fireEvent.click(button('Back'))
    expect(heading('Ingredients for My pancakes')).toBeTruthy()
    fireEvent.click(button('Break it down'))
    act(() => void window.dispatchEvent(new Event('pagehide')))
    expect(stored().steps).toEqual(first)
    fireEvent.click(button('Back'))
    fireEvent.click(button('Back'))
    type(textField(), 'Toast the bread.')
    next()
    fireEvent.click(button('Break it down'))
    expect(heading('Your 1 step')).toBeTruthy()
  })
})

describe('a changed text', () => {
  const TEXT = '2 eggs\n1 cup milk\nWhisk the eggs.'
  const back = () => fireEvent.click(button('Back'))
  const dialog = () => screen.queryByRole('dialog', { name: 'Update the ingredients?' })
  const edit = () => type(within(rows()[0]).getByLabelText('Name'), 'duck eggs')

  function changeText(text: string) {
    back()
    type(textField(), text)
    next()
  }

  test('keeps edited rows, without asking, when it gives the same rows', () => {
    mount()
    toIngredients(TEXT)
    edit()
    changeText(`${TEXT}\n\nServe.`)
    expect(dialog()).toBeNull()
    expect(names()).toEqual(['duck eggs', 'milk'])
  })

  test('replaces rows nobody edited, without asking', () => {
    mount()
    toIngredients(TEXT)
    changeText('3 bananas')
    expect(dialog()).toBeNull()
    expect(names()).toEqual(['bananas'])
  })

  test.each([
    ['a title line', 'Fluffy pancakes\n2 cups flour\nMix and fry.'],
    ['no title line', '2 cups flour\nMix and fry.'],
  ])('a title filled in from a text with %s gives way to that of a new text', (_with, text) => {
    mount()
    toIngredients(text, '')
    // Under the title before, this one's title line would be an ingredient.
    changeText('cheese omelet\n3 eggs\nMethod\nWhisk and fry.')
    expect(heading('Ingredients for cheese omelet')).toBeTruthy()
    expect(names()).toEqual(['eggs'])
  })

  test.each([['after a look at its ingredients', true], ['at once', false]])("so does the example's title, %s", (_when, looked) => {
    mount()
    fireEvent.click(button('Use example'))
    if (looked) {
      next()
      back()
    }
    type(textField(), 'Cheese omelet\n3 eggs\nWhisk and fry.')
    next()
    expect(heading('Ingredients for Cheese omelet')).toBeTruthy()
  })

  test('a typed title stays with a new text, and an emptied one is filled again', () => {
    mount()
    toIngredients('Fluffy pancakes\n2 cups flour\nMix and fry.', '')
    back()
    type(titleField(), 'Brunch')
    next()
    changeText('Cheese omelet\n3 eggs\nWhisk and fry.')
    expect(heading('Ingredients for Brunch')).toBeTruthy()
    back()
    type(titleField(), '')
    next()
    expect(heading('Ingredients for Cheese omelet')).toBeTruthy()
    changeText('Granola\n2 cups oats\nBake.')
    expect(heading('Ingredients for Granola')).toBeTruthy()
  })

  test('a filled title stays when its line was only taken out of the text, until there is another recipe', () => {
    mount()
    toIngredients('Fluffy pancakes\nflour\n2 eggs\nMethod\nWhisk and fry.', '')
    changeText('flour\n2 eggs\nMethod\nWhisk and fry.')
    expect(heading('Ingredients for Fluffy pancakes')).toBeTruthy()
    expect(names()).toEqual(['flour', 'eggs'])
    changeText('cheese omelet\n3 eggs\nMethod\nWhisk and fry.')
    expect(heading('Ingredients for cheese omelet')).toBeTruthy()
    expect(names()).toEqual(['eggs'])
  })

  test('one recipe after another replaces the rows without asking', () => {
    mount()
    toIngredients('Fluffy pancakes\n2 cups flour\nMix and fry.', '')
    // Under the title before, "cheese omelet" would be an ingredient, and the rows would look edited.
    changeText('cheese omelet\n3 eggs\nMethod\nWhisk and fry.')
    changeText('Granola\n2 cups oats\nBake.')
    expect(dialog()).toBeNull()
    expect(heading('Ingredients for Granola')).toBeTruthy()
    expect(names()).toEqual(['oats'])
  })

  // Under another title the first line is no title line but an ingredient.
  test.each([
    ['together with the text', false],
    ['before the text', true],
  ])('a title changed %s is no edit of the rows', (_when, apart) => {
    mount()
    toIngredients('porridge\n1 cup oats\n\nMethod\nStir the oats.', '')
    expect(names()).toEqual(['oats'])
    back()
    type(titleField(), 'Brunch')
    if (apart) {
      next()
      expect(names()).toEqual(['oats'])
      back()
    }
    type(textField(), 'porridge\n1 cup oats\n1 cup milk\n\nMethod\nStir the oats.')
    next()
    expect(dialog()).toBeNull()
    expect(names()).toContain('milk')
  })

  test('asks before replacing edited rows, and Update replaces them', async () => {
    mount()
    toIngredients(TEXT)
    edit()
    changeText('3 bananas')
    const asked = dialog()!
    expect(within(asked).getByText('You changed the recipe text. Updating replaces the changes you made to the list.')).toBeTruthy()
    expect(screen.getByText('Step 1 of 4')).toBeTruthy()
    await userEvent.click(within(asked).getByRole('button', { name: 'Update' }))
    expect(names()).toEqual(['bananas'])
    expect(document.activeElement).toBe(heading('Ingredients for Eggs'))
  })

  test('Keep my list goes on with the rows, and asks once for each change', async () => {
    mount()
    toIngredients(TEXT)
    edit()
    changeText('3 bananas')
    await userEvent.click(within(dialog()!).getByRole('button', { name: 'Keep my list' }))
    expect(names()).toEqual(['duck eggs', 'milk'])
    back()
    next()
    expect(dialog()).toBeNull()
    expect(names()).toEqual(['duck eggs', 'milk'])
    changeText('4 apples')
    expect(dialog()).not.toBeNull()
  })

  test('closing the question stays on stage 1 and it is asked again', () => {
    mount()
    toIngredients(TEXT)
    edit()
    changeText('3 bananas')
    act(() => (dialog() as HTMLDialogElement).close())
    expect(screen.getByText('Step 1 of 4')).toBeTruthy()
    expect(document.activeElement).toBe(button('Next: ingredients'))
    next()
    expect(dialog()).not.toBeNull()
  })

  test('keeps the steps when it gives the same steps, and replaces them when not', () => {
    mount()
    const breakIt = () => {
      fireEvent.click(button('Break it down'))
      act(() => void window.dispatchEvent(new Event('pagehide')))
      return stored().steps
    }
    toIngredients(TEXT)
    const first = breakIt()
    back()
    changeText(`${TEXT}\n`)
    expect(breakIt()).toEqual(first)
    expect(stored().stepsFrom).toEqual({ text: `${TEXT}\n`, title: 'Eggs' })
    back()
    changeText('2 eggs\nFry the eggs.')
    expect(breakIt().map((s: { text: string }) => s.text)).toEqual(['Fry the eggs'])
  })
})

describe('the draft', () => {
  test('is gone once the example is emptied by hand', () => {
    vi.useFakeTimers()
    mount()
    fireEvent.click(button('Use example'))
    expect(absent('Start over')).toBe(false)
    type(titleField(), '')
    type(textField(), '')
    act(() => void vi.advanceTimersByTime(300))
    expect(absent('Start over')).toBe(true)
    expect(stored()).toBeNull()
  })

  test('is restored after the page is left and opened again', () => {
    const page = mount()
    toIngredients()
    type(within(rows()[0]).getByLabelText('Name'), 'duck eggs')
    page.unmount()
    mount()
    expect(heading('Ingredients for Eggs')).toBeTruthy()
    expect(names()).toEqual(['duck eggs', 'milk'])
    // Restoring is not a change of stage, so focus stays where the page put it.
    expect(document.activeElement).not.toBe(heading('Ingredients for Eggs'))
  })

  test('is not shown to another person', () => {
    const page = mount()
    type(titleField(), 'Secret eggs')
    page.unmount()
    mount('u2')
    expect(titleField().value).toBe('')
    expect(localStorage.getItem('be-send-draft:u2')).toBeNull()
  })

  test('Start over clears it after confirming', async () => {
    mount()
    expect(absent('Start over')).toBe(true)
    toIngredients()
    await userEvent.click(button('Start over'))
    const dialog = screen.getByRole('dialog', { name: 'Start over?' })
    expect(within(dialog).getByText('This clears the recipe on this page.')).toBeTruthy()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }))
    expect(names()).toEqual(['eggs', 'milk'])
    expect(document.activeElement).toBe(button('Start over'))
    await userEvent.click(button('Start over'))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Start over' }))
    expect(titleField().value).toBe('')
    expect(textField().value).toBe('')
    expect(document.activeElement).toBe(titleField())
    expect(absent('Start over')).toBe(true)
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  test('a throwing localStorage does not break the page', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('denied')
      })
    }
    const page = mount()
    toIngredients()
    expect(names()).toEqual(['eggs', 'milk'])
    act(() => void window.dispatchEvent(new Event('pagehide')))
    page.unmount()
  })
})

describe('useDraft', () => {
  const FRESH = { stage: 1, title: '', filledTitle: '', text: '', ingredients: [], ingFrom: null, steps: [], stepsFrom: null, recipients: [], attempt: null }
  const FULL = {
    stage: 4,
    title: 'Eggs',
    filledTitle: 'My recipe',
    text: '2 eggs',
    ingredients: [{ id: 'a', name: 'eggs', qty: '2', unit: '' }],
    ingFrom: { text: '2 eggs', title: 'Eggs' },
    steps: [{ id: 'b', text: 'Fry', action: 'stir', media: true, edit: 'Fry it' }],
    stepsFrom: { text: '2 eggs', title: 'Brunch' },
    recipients: ['f1'],
    attempt: { id: 'id-1', recipe: '{"title":"Eggs"}', media: '["k1"]', to: ['f1'] },
  }

  test('saves a change at once, and a run of them 300 ms after the last', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useDraft('u1'))
    act(() => result.current.update({ title: 'E' }))
    expect(stored()).toEqual({ v: 1, ...FRESH, title: 'E' })
    act(() => void vi.advanceTimersByTime(299))
    act(() => result.current.update({ title: 'Eg' }))
    act(() => void vi.advanceTimersByTime(299))
    act(() => result.current.update({ title: 'Eggs' }))
    act(() => void vi.advanceTimersByTime(299))
    expect(stored().title).toBe('E')
    act(() => void vi.advanceTimersByTime(1))
    expect(stored().title).toBe('Eggs')
    act(() => result.current.update({ title: 'Ham' }))
    expect(stored().title).toBe('Ham')
  })

  test.each(['pagehide', 'unmount'])('saves at once on %s', (how) => {
    const { result, unmount } = renderHook(() => useDraft('u1'))
    for (const title of ['E', 'Eggs']) act(() => result.current.update({ title }))
    expect(stored().title).toBe('E')
    if (how === 'unmount') unmount()
    else act(() => void window.dispatchEvent(new Event('pagehide')))
    expect(stored().title).toBe('Eggs')
  })

  test('an update can build on the newest draft', () => {
    const { result } = renderHook(() => useDraft('u1'))
    const { update } = result.current
    act(() => {
      update({ title: 'Eggs' })
      update((draft) => ({ title: `${draft.title} on toast` }))
    })
    expect(result.current.draft.title).toBe('Eggs on toast')
  })

  test.each([
    ['a whole draft', FULL],
    ['one that was never sent', { ...FULL, attempt: null }],
    ['one whose files are gone', { ...FULL, attempt: { ...FULL.attempt, media: null } }],
  ])('reads back %s', (_, draft) => {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, ...draft }))
    expect(renderHook(() => useDraft('u1')).result.current.draft).toEqual(draft)
  })

  test.each([
    ['broken JSON', '{'],
    ['null', 'null'],
    ['another version', JSON.stringify({ v: 2, ...FULL })],
    ['a missing field', JSON.stringify({ v: 1, ...FULL, recipients: undefined })],
    ['an extra field', JSON.stringify({ v: 1, ...FULL, photo: 'x' })],
    ['a stage out of range', JSON.stringify({ v: 1, ...FULL, stage: 5 })],
    ['a wrong title', JSON.stringify({ v: 1, ...FULL, title: 3 })],
    ['a wrong filled title', JSON.stringify({ v: 1, ...FULL, filledTitle: 3 })],
    ['a wrong ingFrom', JSON.stringify({ v: 1, ...FULL, ingFrom: { text: '2 eggs', title: 3 } })],
    ['rows from before their title was kept', JSON.stringify({ v: 1, ...FULL, ingFrom: '2 eggs' })],
    ['steps from before their title was kept', JSON.stringify({ v: 1, ...FULL, stepsFrom: '2 eggs' })],
    ['a wrong row', JSON.stringify({ v: 1, ...FULL, ingredients: [{ id: 'a', name: 'eggs', qty: 2, unit: '' }] })],
    ['a row that is no object', JSON.stringify({ v: 1, ...FULL, ingredients: [null] })],
    ['an unknown action', JSON.stringify({ v: 1, ...FULL, steps: [{ ...FULL.steps[0], action: 'wave' }] })],
    ['a step from before photos', JSON.stringify({ v: 1, ...FULL, steps: [{ id: 'b', text: 'Fry', action: 'stir' }] })],
    ['a wrong photo mark', JSON.stringify({ v: 1, ...FULL, steps: [{ ...FULL.steps[0], media: 'x' }] })],
    ['a wrong open edit', JSON.stringify({ v: 1, ...FULL, steps: [{ ...FULL.steps[0], edit: 3 }] })],
    ['a wrong recipient', JSON.stringify({ v: 1, ...FULL, recipients: [1] })],
    ['a send id from before the last attempt was kept', JSON.stringify({ v: 1, ...FULL, attempt: undefined, sendId: 'id-1' })],
    ['a last attempt that is no object', JSON.stringify({ v: 1, ...FULL, attempt: 'id-1' })],
    ['a last attempt with a wrong id', JSON.stringify({ v: 1, ...FULL, attempt: { ...FULL.attempt, id: 1 } })],
    ['a last attempt without its recipe', JSON.stringify({ v: 1, ...FULL, attempt: { ...FULL.attempt, recipe: undefined } })],
    ['a last attempt with wrong files', JSON.stringify({ v: 1, ...FULL, attempt: { ...FULL.attempt, media: ['k1'] } })],
    ['a last attempt to a wrong friend', JSON.stringify({ v: 1, ...FULL, attempt: { ...FULL.attempt, to: [1] } })],
  ])('starts fresh from %s', (_, raw) => {
    localStorage.setItem(KEY, raw)
    expect(renderHook(() => useDraft('u1')).result.current.draft).toEqual(FRESH)
  })

  test('removes a fresh draft instead of saving it', () => {
    const { result, unmount } = renderHook(() => useDraft('u1'))
    act(() => result.current.update({ title: 'Eggs' }))
    act(() => void window.dispatchEvent(new Event('pagehide')))
    act(() => result.current.update({ title: '' }))
    unmount()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  test('clear removes the draft, with no late save', () => {
    vi.useFakeTimers()
    const { result, unmount } = renderHook(() => useDraft('u1'))
    act(() => result.current.update({ title: 'Eggs' }))
    act(() => void vi.advanceTimersByTime(300))
    act(() => result.current.update({ title: 'Ham' }))
    act(() => result.current.clear())
    expect(result.current.draft).toEqual(FRESH)
    expect(localStorage.getItem(KEY)).toBeNull()
    act(() => void vi.advanceTimersByTime(300))
    unmount()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  test('a changed user gets their own draft, and no draft crosses over', () => {
    localStorage.setItem('be-send-draft:u2', JSON.stringify({ v: 1, ...FRESH, title: 'Theirs' }))
    const { result, rerender, unmount } = renderHook(({ id }) => useDraft(id), { initialProps: { id: 'u1' } })
    act(() => result.current.update({ title: 'Mine' }))
    rerender({ id: 'u2' })
    expect(result.current.draft.title).toBe('Theirs')
    expect(stored().title).toBe('Mine')
    act(() => result.current.update({ text: 'x' }))
    unmount()
    expect(stored()).toEqual({ v: 1, ...FRESH, title: 'Mine' })
    expect(JSON.parse(localStorage.getItem('be-send-draft:u2')!)).toEqual({ v: 1, ...FRESH, title: 'Theirs', text: 'x' })
  })

  test('an update held from before the page was left changes nothing', () => {
    const first = renderHook(() => useDraft('u1'))
    const { update, clear } = first.result.current
    first.unmount()
    const second = renderHook(() => useDraft('u1'))
    act(() => second.result.current.update({ title: 'Newer' }))
    act(() => void window.dispatchEvent(new Event('pagehide')))
    act(() => update({ title: 'Old' }))
    act(() => clear())
    act(() => void window.dispatchEvent(new Event('pagehide')))
    second.unmount()
    expect(stored().title).toBe('Newer')
  })

  test('a late update does not bring back a cleared draft', () => {
    vi.useFakeTimers()
    const first = renderHook(() => useDraft('u1'))
    act(() => first.result.current.update({ title: 'Eggs' }))
    const { update } = first.result.current
    first.unmount()
    const second = renderHook(() => useDraft('u1'))
    act(() => second.result.current.clear())
    act(() => update({ text: 'x' }))
    act(() => void vi.advanceTimersByTime(300))
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  test('an update held from before a change of person changes nothing', () => {
    vi.useFakeTimers()
    const { result, rerender, unmount } = renderHook(({ id }) => useDraft(id), { initialProps: { id: 'u1' } })
    const { update } = result.current
    rerender({ id: 'u2' })
    act(() => update({ title: 'Theirs' }))
    act(() => void vi.advanceTimersByTime(300))
    expect(result.current.draft).toEqual(FRESH)
    unmount()
    expect(localStorage.length).toBe(0)
  })

  describe('with the page open in another tab', () => {
    /** Has the other tab save a draft, or remove it, which the browser tells this one. */
    function otherTab(draft: object | null, key = KEY) {
      if (draft) localStorage.setItem(key, JSON.stringify({ v: 1, ...FRESH, ...draft }))
      else localStorage.removeItem(key)
      act(() => void window.dispatchEvent(new StorageEvent('storage', { key })))
    }

    test('goes along with what is saved there', () => {
      const { result } = renderHook(() => useDraft('u1'))
      otherTab({ title: 'Eggs' })
      expect(result.current.draft.title).toBe('Eggs')
      otherTab(null)
      expect(result.current.draft).toEqual(FRESH)
      otherTab({ title: 'Ham' })
      // Back to what it was before that, which is a change too.
      act(() => result.current.update({ title: '' }))
      expect(stored()).toBeNull()
    })

    test('keeps what is typed here and not saved yet', () => {
      vi.useFakeTimers()
      const { result } = renderHook(() => useDraft('u1'))
      for (const title of ['H', 'Ham']) act(() => result.current.update({ title }))
      otherTab({ title: 'Eggs' })
      expect(result.current.draft.title).toBe('Ham')
      act(() => void vi.advanceTimersByTime(300))
      expect(stored().title).toBe('Ham')
      otherTab({ title: 'Toast' })
      expect(result.current.draft.title).toBe('Toast')
    })

    test('counts an update that changes nothing as nothing to save', () => {
      localStorage.setItem(KEY, JSON.stringify({ v: 1, ...FULL }))
      const { result } = renderHook(() => useDraft('u1'))
      // As when the friends have loaded, twice, and nobody is gone.
      for (let i = 0; i < 2; i++) act(() => result.current.update({ recipients: ['f1'] }))
      otherTab({ title: 'Eggs on toast' })
      expect(result.current.draft.title).toBe('Eggs on toast')
    })

    test("leaves another person's draft there", () => {
      const { result } = renderHook(() => useDraft('u1'))
      act(() => result.current.update({ title: 'Mine' }))
      act(() => void window.dispatchEvent(new Event('pagehide')))
      localStorage.setItem(KEY, JSON.stringify({ v: 1, ...FRESH, title: 'Not told yet' }))
      otherTab({ title: 'Theirs' }, 'be-send-draft:u2')
      expect(result.current.draft.title).toBe('Mine')
    })

    test('opens it as this page has to by now', () => {
      const { result, rerender } = renderHook(({ stage }) => useDraft('u1', (kept) => ({ ...kept, stage })), {
        initialProps: { stage: 1 as Draft['stage'] },
      })
      rerender({ stage: 3 })
      otherTab({ stage: 4, title: 'Eggs' })
      expect(result.current.draft).toMatchObject({ stage: 3, title: 'Eggs' })
    })
  })

  test('keeps a change made before the mount effect runs', () => {
    const { result, unmount } = renderHook(() => {
      const kept = useDraft('u1')
      // A layout effect runs before every effect of the hook.
      useLayoutEffect(() => kept.update({ title: 'Early' }), []) // eslint-disable-line react-hooks/exhaustive-deps
      return kept
    })
    act(() => result.current.update({ text: 'x' }))
    unmount()
    expect(stored()).toEqual({ v: 1, ...FRESH, title: 'Early', text: 'x' })
  })
})
