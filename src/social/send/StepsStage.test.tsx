// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import * as api from '../api.ts'
import { AuthContext, type Auth } from '../auth-context.ts'
import { AppRoutes } from '../SocialApp.tsx'
import { prepareMedia } from './media.ts'
import { ingredientRows } from './prefill.ts'
import type { StepRow } from './useDraft.ts'

vi.mock('../api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  getFeed: vi.fn(async () => ({ items: [], next: null })),
  uploadMedia: vi.fn(),
  removeMedia: vi.fn(),
  breakdownWithAi: vi.fn(),
}))
// Needs a canvas and a video player, which jsdom lacks. media.test.ts covers it.
vi.mock('./media.ts', () => ({ prepareMedia: vi.fn() }))

const ME: api.Me = { id: 'u1', name: 'Maya', faceKey: 'k1', onboarded: true, friendsCount: 1, requestCount: 0 }
const KEY = 'be-send-draft:u1'
/** The rules give 3 steps for this one. */
const TEXT = '2 eggs\n1 cup milk\n\nMethod\nWhisk the eggs.\nFry them.\nServe.'

const page = (auth: Partial<Auth> = {}) => (
  <StrictMode>
    <AuthContext
      value={{ status: 'signed_in', me: ME, error: null, retry: vi.fn(), signedIn: vi.fn(), setMe: vi.fn(), signOut: vi.fn(), ...auth }}
    >
      <MemoryRouter initialEntries={['/send']}>
        <AppRoutes />
      </MemoryRouter>
    </AuthContext>
  </StrictMode>
)

const step = (id: string, text: string, over: Partial<StepRow> = {}): StepRow => ({ id, text, action: 'stir', media: false, edit: null, ...over })
const WHISK = step('s1', 'Whisk the eggs', { action: 'whisk' })
const FRY = step('s2', 'Fry them')
const SERVE = step('s3', 'Serve', { action: 'serve' })

/** Opens the page on stage 3 with these steps, as a draft kept on the device. */
function open(steps: StepRow[] = [WHISK, FRY, SERVE], text = TEXT) {
  const draft = { stage: 3, title: 'Eggs', text, ingredients: ingredientRows(text, 'Eggs'), ingFrom: text, steps, stepsFrom: text, recipients: [] }
  localStorage.setItem(KEY, JSON.stringify({ v: 1, ...draft }))
  return render(page())
}

const button = (name: string) => screen.getByRole('button', { name })
const heading = (name: string) => screen.getByRole('heading', { level: 2, name })
const cards = () => screen.getAllByRole('group', { name: /^Step \d+$/ })
const card = (n: number) => within(screen.getByRole('group', { name: `Step ${n}` }))
const action = (n: number) => card(n).getByLabelText('Action') as HTMLSelectElement
const field = (n: number) => card(n).getByRole('textbox') as HTMLTextAreaElement
const type = (n: number, value: string) => fireEvent.change(field(n), { target: { value } })
const inCard = (n: number, name: string) => card(n).getByRole('button', { name })
const press = (n: number, name: string) => userEvent.click(inCard(n, name))
const texts = () => cards().map((c) => c.querySelector('p')!.textContent)
const next = () => button('Next: choose friends')
const blocked = (b: HTMLElement) => b.getAttribute('aria-disabled') === 'true'
const figures = () => cards().map((c) => within(c).getByRole('img', { name: /^You, / }).getAttribute('aria-label'))
/** The steps as saved on the device. */
function saved(): StepRow[] {
  act(() => void window.dispatchEvent(new Event('pagehide')))
  return JSON.parse(localStorage.getItem(KEY)!).steps
}

const PHOTO = new File(['photo'], 'toast.jpg', { type: 'image/jpeg' })
const CLIP = new File(['video'], 'fry.mp4', { type: 'video/mp4' })
const ADD = 'Add your photo or video (optional)'
/** The files being prepared, answered by hand: all of them, or the first with a refusal. */
let picked: { ok(): void; refuse(e: unknown): void }[]
const prepared = () => act(async () => picked.splice(0).forEach((p) => p.ok()))
const refused = (message: string) => act(async () => picked.shift()!.refuse(new api.PlainError(message)))
/** Each upload, answered by hand. */
let uploads: { signal: AbortSignal; progress(fraction: number): void; answer(key: string): Promise<void> }[]

const pick = (n: number, file = PHOTO) => userEvent.upload(screen.getByRole('group', { name: `Step ${n}` }).querySelector('input')!, file)
/** What a card says about its file, announced politely. */
const status = (n: number) => screen.getByRole('group', { name: `Step ${n}` }).querySelector('[aria-live="polite"]')!.textContent

/** Gives a step a finished upload, the nth of the test, counted from 0. */
async function addPhoto(n: number, nth = 0) {
  await pick(n)
  await prepared()
  await uploads[nth].answer(`k${n}`)
}

beforeEach(() => {
  localStorage.clear()
  // jsdom has no modal dialogs and no object URLs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
  let made = 0
  URL.createObjectURL = vi.fn(() => `blob:${++made}`)
  URL.revokeObjectURL = vi.fn()

  picked = []
  vi.mocked(prepareMedia)
    .mockReset()
    .mockImplementation(
      (file) =>
        new Promise((resolve, reject) =>
          picked.push({ ok: () => resolve({ blob: file, type: file === CLIP ? 'video' : 'image' }), refuse: reject }),
        ),
    )
  uploads = []
  vi.mocked(api.uploadMedia)
    .mockReset()
    .mockImplementation(
      (blob, onProgress, signal) =>
        new Promise((resolve) =>
          uploads.push({
            signal: signal!,
            progress: (fraction) => act(() => onProgress!(fraction)),
            answer: (key) => act(async () => resolve({ key, type: blob === CLIP ? 'video' : 'image' })),
          }),
        ),
    )
  vi.mocked(api.removeMedia).mockReset().mockResolvedValue(undefined)
  vi.mocked(api.breakdownWithAi).mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the cards', () => {
  test('Break it down gives a card per step, without the title, and the chef acts each one out', () => {
    render(page())
    fireEvent.change(screen.getByLabelText('Recipe'), { target: { value: 'My pancakes\n2 eggs\nWhisk the eggs.\nFry them.' } })
    fireEvent.click(button('Next: ingredients'))
    fireEvent.click(button('Break it down'))
    expect(heading('Your 2 steps')).toBeTruthy()
    expect(screen.getByText('Change any action with its dropdown.')).toBeTruthy()
    expect(cards()).toHaveLength(2)
    expect(card(1).getByText('Whisk the eggs')).toBeTruthy()
    expect(card(2).getByText('Fry them')).toBeTruthy()
    expect(figures()).toEqual(['You, whisk', 'You, stir'])
    expect(cards()[0].querySelector('img.fig-head')?.getAttribute('src')).toBe(api.faceUrl('u1', 'k1'))
  })

  test('the action select offers the 11 actions, and changing it changes the figure', async () => {
    open()
    expect([...action(1).options].map((o) => o.text)).toEqual([
      'Chop', 'Mash', 'Stir', 'Pour', 'Toast', 'Spread', 'Crack', 'Whisk', 'Flip', 'Sprinkle', 'Serve',
    ])
    expect(action(1).value).toBe('whisk')
    await userEvent.selectOptions(action(1), 'Flip')
    expect(figures()).toEqual(['You, flip', 'You, stir', 'You, serve'])
    expect(saved().map((s) => s.action)).toEqual(['flip', 'stir', 'serve'])
  })

  test('Your recipe text holds the paste as it was, line breaks and all', () => {
    open()
    const panel = screen.getByText('Your recipe text').closest('details')!
    expect(panel.open).toBe(false)
    expect(panel.querySelector('p')!.textContent).toBe(TEXT)
  })

  test('Next goes to the friends, and Back returns to the steps', () => {
    open()
    fireEvent.click(button('Next: choose friends'))
    expect(document.activeElement).toBe(heading('Who gets Eggs?'))
    expect(screen.getByText('Step 4 of 4')).toBeTruthy()
    fireEvent.click(button('Back'))
    expect(document.activeElement).toBe(heading('Your 3 steps'))
    fireEvent.click(button('Back'))
    expect(heading('Ingredients for Eggs')).toBeTruthy()
  })
})

describe('editing a step', () => {
  test('Edit opens the text with a counter, and Save keeps it trimmed and on one line', async () => {
    open()
    await press(1, 'Edit')
    expect(field(1).value).toBe('Whisk the eggs')
    expect(document.activeElement).toBe(field(1))
    // Typing goes on after the text, not in front of it.
    expect(field(1).selectionStart).toBe(14)
    expect(card(1).getByText('14 / 200')).toBeTruthy()
    type(1, '  Whisk the eggs\nuntil \n\n foamy \n')
    expect(card(1).getByText('26 / 200')).toBeTruthy()
    await press(1, 'Save')
    expect(card(1).getByText('Whisk the eggs until foamy')).toBeTruthy()
    expect(document.activeElement).toBe(inCard(1, 'Edit'))
    expect(saved()[0]).toEqual({ ...WHISK, text: 'Whisk the eggs until foamy' })
  })

  test('another text keeps the action, which the person may have chosen', async () => {
    open()
    await press(1, 'Edit')
    type(1, 'Pour in the milk')
    await press(1, 'Save')
    expect(action(1).value).toBe('whisk')
  })

  test.each([
    ['Cancel', () => press(1, 'Cancel')],
    ['Escape', async () => void fireEvent.keyDown(field(1), { key: 'Escape' })],
  ])('%s leaves the step as it was', async (_how, giveUp) => {
    open()
    await press(1, 'Edit')
    type(1, 'Something else')
    await giveUp()
    expect(card(1).getByText('Whisk the eggs')).toBeTruthy()
    expect(document.activeElement).toBe(inCard(1, 'Edit'))
    expect(saved()[0]).toEqual(WHISK)
  })

  test('Escape that only closes a keyboard suggestion does not throw the edit away', async () => {
    open()
    await press(1, 'Edit')
    type(1, 'Whisk the 卵')
    fireEvent.keyDown(field(1), { key: 'Escape', isComposing: true })
    expect(field(1).value).toBe('Whisk the 卵')
  })

  test.each([
    ['blank', ' \n ', '0 / 200'],
    ['invisible', '\u200B\u200B', '2 / 200'],
    ['201 characters long', 'a'.repeat(201), '201 / 200'],
  ])('Save is blocked while the text is %s', async (_what, value, counter) => {
    open()
    await press(1, 'Edit')
    type(1, value)
    expect(document.getElementById(field(1).getAttribute('aria-describedby')!)!.textContent).toBe(counter)
    expect(blocked(inCard(1, 'Save'))).toBe(true)
    await press(1, 'Save')
    expect(field(1).value).toBe(value)
    expect(field(1).getAttribute('aria-invalid')).toBe(value.length > 200 ? 'true' : null)
  })

  test('exactly 200 characters can be saved', async () => {
    open()
    await press(1, 'Edit')
    type(1, ` ${'a'.repeat(200)} `)
    await press(1, 'Save')
    expect(card(1).getByText('a'.repeat(200))).toBeTruthy()
  })

  test('an open editor blocks Next, which says why', async () => {
    open()
    expect(blocked(next())).toBe(false)
    await press(2, 'Edit')
    expect(blocked(next())).toBe(true)
    const why = screen.getByText("Save or cancel the step you're editing.")
    expect(why.getAttribute('aria-live')).toBe('polite')
    expect(next().getAttribute('aria-describedby')).toBe(why.id)
    fireEvent.click(next())
    expect(heading('Your 3 steps')).toBeTruthy()
    await press(2, 'Cancel')
    expect(why.textContent).toBe('')
    expect(blocked(next())).toBe(false)
  })

  test('an open editor keeps its text through Back, another page and a reload, without taking the focus', async () => {
    const first = open()
    await press(2, 'Edit')
    type(2, 'Fry them slo')
    fireEvent.click(button('Back'))
    fireEvent.click(button('Break it down'))
    expect(field(2).value).toBe('Fry them slo')
    expect(document.activeElement).toBe(heading('Your 3 steps'))
    first.unmount()
    render(page())
    expect(field(2).value).toBe('Fry them slo')
    expect(document.activeElement).not.toBe(field(2))
  })

  test('a step the rules left over 200 characters says so, and blocks Next until it is shortened', async () => {
    open([WHISK, FRY, step('s3', 'a'.repeat(236))])
    expect(card(3).getByText('This step is 236 characters. Shorten it to 200 or less.')).toBeTruthy()
    expect(screen.getByText('Shorten step 3 to 200 characters first.')).toBeTruthy()
    expect(blocked(next())).toBe(true)
    fireEvent.click(next())
    expect(heading('Your 3 steps')).toBeTruthy()
    await press(3, 'Edit')
    // The open editor comes first.
    expect(screen.queryByText('Shorten step 3 to 200 characters first.')).toBeNull()
    expect(screen.getByText("Save or cancel the step you're editing.")).toBeTruthy()
    type(3, 'a'.repeat(200))
    await press(3, 'Save')
    expect(card(3).queryByText(/Shorten it/)).toBeNull()
    fireEvent.click(next())
    expect(heading('Who gets Eggs?')).toBeTruthy()
  })
})

describe('adding and deleting steps', () => {
  test('Add a step opens a card to write in, and its action comes from the text', async () => {
    open()
    await userEvent.click(button('Add a step'))
    expect(heading('Your 4 steps')).toBeTruthy()
    expect(field(4).value).toBe('')
    expect(document.activeElement).toBe(field(4))
    type(4, 'Flip the pancake')
    await press(4, 'Save')
    expect(card(4).getByText('Flip the pancake')).toBeTruthy()
    expect(action(4).value).toBe('flip')
    expect(document.activeElement).toBe(inCard(4, 'Edit'))
    expect(saved()[3]).toMatchObject({ text: 'Flip the pancake', action: 'flip', media: false, edit: null })
  })

  test('a new step gets its other controls once it is saved, so Cancel has only text to drop', async () => {
    open()
    await userEvent.click(button('Add a step'))
    expect(card(4).queryByLabelText('Action')).toBeNull()
    expect(card(4).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancel', 'Save'])
  })

  test.each(['', 'Flip it'])('Cancel on a new step with %j in it removes the card', async (typed) => {
    open()
    await userEvent.click(button('Add a step'))
    type(4, typed)
    await press(4, 'Cancel')
    expect(texts()).toEqual(['Whisk the eggs', 'Fry them', 'Serve'])
    expect(document.activeElement).toBe(button('Add a step'))
  })

  test('there are at most 8 steps', async () => {
    open(Array.from({ length: 7 }, (_, i) => step(`s${i}`, `Stir ${i}`)))
    await userEvent.click(button('Add a step'))
    expect(cards()).toHaveLength(8)
    expect(screen.queryByRole('button', { name: 'Add a step' })).toBeNull()
    await press(8, 'Cancel')
    expect(document.activeElement).toBe(button('Add a step'))
  })

  test("Delete step moves focus to the next card's heading, or the last one's", async () => {
    open()
    await press(1, 'Delete step')
    expect(texts()).toEqual(['Fry them', 'Serve'])
    expect(document.activeElement).toBe(card(1).getByRole('heading', { name: 'Step 1' }))
    await press(2, 'Delete step')
    expect(texts()).toEqual(['Fry them'])
    expect(document.activeElement).toBe(card(1).getByRole('heading', { name: 'Step 1' }))
    expect(saved()).toEqual([FRY])
  })

  test('the only step stays, also beside a new one that is not saved', async () => {
    open([WHISK])
    expect(blocked(inCard(1, 'Delete step'))).toBe(true)
    await press(1, 'Delete step')
    expect(texts()).toEqual(['Whisk the eggs'])
    await userEvent.click(button('Add a step'))
    expect(blocked(inCard(1, 'Delete step'))).toBe(true)
    type(2, 'Serve')
    await press(2, 'Save')
    expect(blocked(inCard(1, 'Delete step'))).toBe(false)
  })
})

describe('a photo or video', () => {
  test('is made ready, uploads with a progress bar, and then shows', async () => {
    open()
    await pick(1)
    expect(status(1)).toBe('Getting it ready')
    await prepared()
    expect(status(1)).toBe('Uploading')
    const bar = card(1).getByRole('progressbar', { name: 'Uploading' }) as HTMLProgressElement
    expect(bar.value).toBe(0)
    uploads[0].progress(0.4)
    expect(bar.value).toBe(0.4)
    // The bar moves outside the announced text, so the ticks are not read out.
    expect(status(1)).toBe('Uploading')
    expect(bar.closest('[aria-live]')).toBeNull()
    await uploads[0].answer('k1')
    expect(status(1)).toBe('Photo added')
    expect(card(1).getByAltText('Your photo for this step').getAttribute('src')).toBe('blob:1')
    expect(card(1).queryByRole('progressbar')).toBeNull()
    expect(card(2).queryByAltText('Your photo for this step')).toBeNull()
  })

  test.each([
    [false, 'plays'],
    [true, 'stands still'],
  ])('a video shows muted and looping; with reduced motion %s it %s', async (reduced) => {
    vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener: () => {}, removeEventListener: () => {} }))
    open()
    await pick(1, CLIP)
    await prepared()
    await uploads[0].answer('k1')
    expect(status(1)).toBe('Video added')
    const video = card(1).getByLabelText('Your video for this step') as HTMLVideoElement
    expect(video.getAttribute('src')).toBe('blob:1')
    expect(video).toMatchObject({ muted: true, loop: true, autoplay: !reduced })
    expect(video.hasAttribute('playsinline')).toBe(true)
  })

  test('Cancel stops the upload and brings the add button back', async () => {
    open()
    await pick(1)
    await prepared()
    await press(1, 'Cancel')
    expect(uploads[0].signal.aborted).toBe(true)
    expect(status(1)).toBe('')
    expect(inCard(1, ADD)).toBeTruthy()
    expect(blocked(next())).toBe(false)
  })

  test('Remove deletes it from the Worker, and the same file can be picked again', async () => {
    open()
    await addPhoto(1)
    await press(1, 'Remove')
    expect(api.removeMedia).toHaveBeenCalledExactlyOnceWith('k1')
    expect(card(1).queryByAltText('Your photo for this step')).toBeNull()
    await pick(1)
    expect(status(1)).toBe('Getting it ready')
  })

  test('the focus stays with its button, whatever that does next', async () => {
    open()
    inCard(1, ADD).focus()
    // Unlike userEvent.upload, as a file dialog does it: the focus is still where it was.
    fireEvent.change(cards()[0].querySelector('input')!, { target: { files: [PHOTO] } })
    expect(document.activeElement).toBe(inCard(1, 'Cancel'))
    await prepared()
    expect(document.activeElement).toBe(inCard(1, 'Cancel'))
    await uploads[0].answer('k1')
    expect(document.activeElement).toBe(inCard(1, 'Remove'))
    await press(1, 'Remove')
    expect(document.activeElement).toBe(inCard(1, ADD))
  })

  test('a refused file says why, and another can be picked', async () => {
    open()
    await pick(1, CLIP)
    await refused('Videos can be up to 30 seconds.')
    expect(status(1)).toBe('Videos can be up to 30 seconds.')
    expect(inCard(1, ADD)).toBeTruthy()
    expect(blocked(next())).toBe(false)
    await pick(1)
    expect(status(1)).toBe('Getting it ready')
  })

  test('Next waits for uploads, before any other reason', async () => {
    open([WHISK, FRY, step('s3', 'a'.repeat(201))])
    await press(2, 'Edit')
    await pick(1)
    expect(screen.getByText('Wait for uploads to finish.')).toBeTruthy()
    await prepared()
    expect(screen.getByText('Wait for uploads to finish.')).toBeTruthy()
    fireEvent.click(next())
    expect(heading('Your 3 steps')).toBeTruthy()
    await uploads[0].answer('k1')
    expect(screen.queryByText('Wait for uploads to finish.')).toBeNull()
    expect(screen.getByText("Save or cancel the step you're editing.")).toBeTruthy()
  })

  test('goes with its step when that is deleted', async () => {
    open()
    await addPhoto(1)
    await pick(2)
    await prepared()
    await press(1, 'Delete step')
    expect(api.removeMedia).toHaveBeenCalledExactlyOnceWith('k1')
    expect(uploads[1].signal.aborted).toBe(false)
    // Fry them, now the first card, is still uploading.
    await press(1, 'Delete step')
    expect(uploads[1].signal.aborted).toBe(true)
    expect(blocked(next())).toBe(false)
  })

  test('goes when the person starts over', async () => {
    open()
    await addPhoto(1)
    await userEvent.click(button('Start over'))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Start over?' })).getByRole('button', { name: 'Start over' }))
    expect(api.removeMedia).toHaveBeenCalledExactlyOnceWith('k1')
  })
})

/** Uploads change the page at any time, so a key or click can come after a change is shown and before
 * React runs its effects. act runs both at once, so these tests do without it. */
describe('at the moment an upload changes the page', () => {
  /** Runs `press` in that gap, the next time the page changes. */
  const inTheGap = (press: () => void) =>
    new Promise<void>((done) => {
      new MutationObserver((_, observer) => {
        observer.disconnect()
        press()
        done()
      }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true })
    })

  test('a key pressed as it fails is kept', async () => {
    open()
    await press(1, 'Edit')
    await pick(2)
    const typed = inTheGap(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(1), 'Whisk the eggs well')
      field(1).dispatchEvent(new Event('input', { bubbles: true }))
    })
    picked.shift()!.refuse(new api.PlainError('No.'))
    await typed
    await vi.waitFor(() => expect(saved()[1].media).toBe(false))
    expect(field(1).value).toBe('Whisk the eggs well')
  })

  test.each([
    ['Add a step', 3, () => button('Add a step').click(), () => field(4)],
    ['Delete step', 3, () => inCard(1, 'Delete step').click(), () => card(1).getByRole('heading')],
    ['Add ingredient', 2, () => button('Add ingredient').click(), () => screen.getAllByLabelText('Name').at(-1)],
    ['Start over', 3, () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Start over' }).click(), () => screen.getByLabelText('Recipe title')],
  ] as const)('%s pressed as it moves on still moves the focus', async (_what, stage, click, target) => {
    open()
    await pick(2)
    await prepared()
    if (stage === 2) fireEvent.click(button('Back'))
    await userEvent.click(button('Start over'))
    const clicked = inTheGap(click)
    const [, onProgress] = vi.mocked(api.uploadMedia).mock.calls[0]
    onProgress!(0.5)
    await clicked
    await act(async () => {})
    expect(document.activeElement).toBe(target())
  })
})

describe('photos away from the page', () => {
  test('a look at the Feed keeps a photo, and an upload goes on', async () => {
    open()
    await addPhoto(1)
    await pick(2)
    await prepared()
    await userEvent.click(screen.getByRole('link', { name: 'Feed' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Feed' })).toBeTruthy()
    expect(uploads[1].signal.aborted).toBe(false)
    await uploads[1].answer('k2')
    await userEvent.click(screen.getByRole('link', { name: 'Send a recipe' }))
    expect(status(1)).toBe('Photo added')
    expect(status(2)).toBe('Photo added')
    expect(api.removeMedia).not.toHaveBeenCalled()
  })

  test.each([
    ['signing out', { status: 'signed_out', me: null }],
    ['another person', { me: { ...ME, id: 'u2' } }],
  ] as const)('%s stops the uploads', async (_who, auth) => {
    const { rerender } = open()
    await pick(1)
    await prepared()
    // The same person with a new name is no reason to.
    rerender(page({ me: { ...ME, name: 'Maja' } }))
    expect(uploads[0].signal.aborted).toBe(false)
    rerender(page(auth))
    expect(uploads[0].signal.aborted).toBe(true)
  })

  const LOST = "Your photo or video wasn't kept after the page reloaded. Add it again."

  test('after a reload the card says its photo is gone, until one is added', async () => {
    open([{ ...WHISK, media: true }, FRY])
    expect(status(1)).toBe(LOST)
    expect(status(2)).toBe('')
    await pick(1)
    await prepared()
    await uploads[0].answer('k1')
    expect(status(1)).toBe('Photo added')
    expect(card(1).queryByRole('button', { name: 'Dismiss' })).toBeNull()
  })

  test('or until it is dismissed', async () => {
    open([{ ...WHISK, media: true }, FRY])
    await press(1, 'Dismiss')
    expect(status(1)).toBe('')
    expect(document.activeElement).toBe(inCard(1, ADD))
    expect(saved()[0]).toEqual(WHISK)
  })

  test('the draft marks the steps that have a photo, from the pick until it is gone', async () => {
    open()
    const marked = () => saved().map((s) => s.media)
    await pick(2)
    expect(marked()).toEqual([false, true, false])
    await prepared()
    await uploads[0].answer('k1')
    expect(marked()).toEqual([false, true, false])
    await press(2, 'Remove')
    expect(marked()).toEqual([false, false, false])
    expect(status(2)).toBe('')
    // A refused file was never there, so a reload must not call it lost.
    await pick(3)
    await refused("That file isn't a photo or video we can use.")
    expect(marked()).toEqual([false, false, false])
    expect(status(3)).toBe("That file isn't a photo or video we can use.")
  })
})

describe('the AI offer', () => {
  const offer = (count: string) => screen.queryByText(`Only ${count}. Want help making 5 to 8? It replaces the steps below.`)
  const six = ['Crack', 'Whisk', 'Pour', 'Stir', 'Flip', 'Serve'].map((text) => ({ text: `${text} it`, action: 'pour' as const }))
  /** The AI's answer to the first request, given by hand. */
  let answer: (steps: typeof six) => Promise<void>
  let fail: (e: unknown) => Promise<void>

  beforeEach(() => {
    vi.mocked(api.breakdownWithAi).mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          answer = (steps) => act(async () => resolve(steps))
          fail = (e) => act(async () => reject(e))
        }),
    )
  })

  test('shows below 5 steps, and goes at 5', async () => {
    open([WHISK, FRY, SERVE, step('s4', 'Eat')])
    expect(offer('4 steps')).toBeTruthy()
    await userEvent.click(button('Add a step'))
    expect(offer('5 steps')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Use AI' })).toBeNull()
    await press(5, 'Cancel')
    expect(offer('4 steps')).toBeTruthy()
    for (let i = 0; i < 3; i++) await press(1, 'Delete step')
    expect(offer('1 step')).toBeTruthy()
  })

  test('does not show when the rules found 5 and the person deleted some', () => {
    open([WHISK, FRY], 'Method\nCrack the eggs.\nWhisk them.\nHeat a pan.\nFry them.\nServe.')
    expect(screen.queryByRole('button', { name: 'Use AI' })).toBeNull()
  })

  test('Use AI sends the recipe once, and nothing can be changed until it answers', async () => {
    open()
    await userEvent.click(button('Use AI'))
    expect(api.breakdownWithAi).toHaveBeenCalledExactlyOnceWith({ title: 'Eggs', text: TEXT })
    expect(blocked(button('Asking the AI'))).toBe(true)
    await userEvent.click(button('Asking the AI'))
    expect(api.breakdownWithAi).toHaveBeenCalledTimes(1)
    await press(1, 'Edit')
    expect(card(1).queryByRole('textbox')).toBeNull()
    await userEvent.click(button('Add a step'))
    expect(cards()).toHaveLength(3)
    expect(action(1).matches(':disabled')).toBe(true)
    expect(screen.getByText('Wait for the AI to finish.')).toBeTruthy()
    fireEvent.click(next())
    expect(heading('Your 3 steps')).toBeTruthy()
    await fail(new api.ApiError('ai_failed'))
    await press(1, 'Edit')
    expect(field(1)).toBeTruthy()
  })

  test('its steps replace the ones there, and a photo stays with its place', async () => {
    open()
    await addPhoto(2)
    await userEvent.click(button('Use AI'))
    await answer(six)
    expect(document.activeElement).toBe(heading('Your 6 steps'))
    expect(texts()).toEqual(['Crack it', 'Whisk it', 'Pour it', 'Stir it', 'Flip it', 'Serve it'])
    expect(figures()).toEqual(Array(6).fill('You, pour'))
    expect(card(2).getByAltText('Your photo for this step')).toBeTruthy()
    expect(api.removeMedia).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Use AI' })).toBeNull()
    const steps = saved()
    expect(steps.slice(0, 3).map((s) => s.id)).toEqual(['s1', 's2', 's3'])
    expect(new Set(steps.map((s) => s.id)).size).toBe(6)
    expect(steps.map((s) => s.media)).toEqual([false, true, false, false, false, false])
    fireEvent.click(next())
    expect(heading('Who gets Eggs?')).toBeTruthy()
  })

  test('a photo lost in a reload is still missed after it', async () => {
    open([{ ...WHISK, media: true }, FRY])
    await userEvent.click(button('Use AI'))
    await answer(six)
    expect(status(1)).toMatch(/wasn't kept after the page reloaded/)
    expect(status(2)).toBe('')
  })

  test('with fewer steps than before, the photos of the rest are deleted', async () => {
    open()
    await addPhoto(3)
    await userEvent.click(button('Use AI'))
    await answer(six.slice(0, 2))
    expect(texts()).toEqual(['Crack it', 'Whisk it'])
    expect(api.removeMedia).toHaveBeenCalledExactlyOnceWith('k3')
  })

  test('a failure says so politely and keeps the steps', async () => {
    open()
    await userEvent.click(button('Use AI'))
    await fail(new api.ApiError('ai_failed'))
    const message = screen.getByText("The AI couldn't help this time. Your steps are still here to edit.")
    expect(message.getAttribute('aria-live')).toBe('polite')
    expect(texts()).toEqual(['Whisk the eggs', 'Fry them', 'Serve'])
    expect(blocked(next())).toBe(false)
    vi.mocked(api.breakdownWithAi).mockResolvedValue(six)
    await userEvent.click(button('Use AI'))
    expect(heading('Your 6 steps')).toBeTruthy()
  })

  test('an answer that comes after the person went back changes nothing', async () => {
    open()
    await userEvent.click(button('Use AI'))
    fireEvent.click(button('Back'))
    await answer(six)
    expect(heading('Ingredients for Eggs')).toBeTruthy()
    fireEvent.click(button('Break it down'))
    expect(texts()).toEqual(['Whisk the eggs', 'Fry them', 'Serve'])
  })

  test('an open editor holds it back, so what is typed is not replaced', async () => {
    open()
    await press(1, 'Edit')
    type(1, 'Whisk the eggs well')
    expect(blocked(button('Use AI'))).toBe(true)
    await userEvent.click(button('Use AI'))
    expect(api.breakdownWithAi).not.toHaveBeenCalled()
    const why = button('Use AI').closest('.card')!.querySelector('[aria-live="polite"]')!
    expect(why.textContent).toBe("Save or cancel the step you're editing.")
    await press(1, 'Save')
    expect(why.textContent).toBe('')
    expect(blocked(button('Use AI'))).toBe(false)
  })
})

describe('a changed recipe text', () => {
  const question = () => screen.queryByRole('dialog', { name: 'Update the steps?' })
  const choose = (name: string) => userEvent.click(within(question()!).getByRole('button', { name }))

  /** Back to the text, changes it, and asks for the steps again. */
  function breakDownAgain(text = '2 eggs\n1 cup milk\n\nMethod\nBoil the eggs.\nPeel them.') {
    fireEvent.click(button('Back'))
    fireEvent.click(button('Back'))
    fireEvent.change(screen.getByLabelText('Recipe'), { target: { value: text } })
    fireEvent.click(button('Next: ingredients'))
    fireEvent.click(button('Break it down'))
  }

  test('replaces steps nobody changed without asking', () => {
    open()
    breakDownAgain()
    expect(question()).toBeNull()
    expect(texts()).toEqual(['Boil the eggs', 'Peel them'])
    expect(saved()[0]).toMatchObject({ media: false, edit: null })
  })

  test.each([
    ['another text', async () => {
      await press(1, 'Edit')
      type(1, 'Whisk')
      await press(1, 'Save')
    }],
    ['a text still being typed', () => press(1, 'Edit')],
    ['another action', () => userEvent.selectOptions(action(1), 'Flip')],
    ['a step added', async () => {
      await userEvent.click(button('Add a step'))
      type(4, 'Eat')
      await press(4, 'Save')
    }],
    ['a step deleted', () => press(3, 'Delete step')],
    ['a photo', () => addPhoto(1)],
    ["the AI's steps", async () => {
      vi.mocked(api.breakdownWithAi).mockResolvedValue([{ text: 'Whisk the eggs', action: 'whisk' }])
      await userEvent.click(button('Use AI'))
    }],
  ])('asks first when there is %s', async (_what, change) => {
    open()
    await change()
    breakDownAgain()
    expect(question()).not.toBeNull()
    expect(within(question()!).getByText('You changed the recipe text. Updating replaces the changes and photos on your steps.')).toBeTruthy()
    expect(screen.getByText('Step 2 of 4')).toBeTruthy()
  })

  test('that gives the same steps keeps changed ones without asking', async () => {
    open()
    await press(3, 'Delete step')
    breakDownAgain(TEXT.replace('1 cup milk', '2 cups milk'))
    expect(question()).toBeNull()
    expect(texts()).toEqual(['Whisk the eggs', 'Fry them'])
  })

  test('Update replaces the steps and deletes their photos', async () => {
    open()
    await addPhoto(1)
    breakDownAgain()
    await choose('Update')
    expect(texts()).toEqual(['Boil the eggs', 'Peel them'])
    expect(document.activeElement).toBe(heading('Your 2 steps'))
    expect(api.removeMedia).toHaveBeenCalledExactlyOnceWith('k1')
    expect(saved().map((s) => s.media)).toEqual([false, false])
  })

  test('Keep my steps goes on with them, and asks once for each change of the text', async () => {
    open()
    await addPhoto(1)
    breakDownAgain()
    await choose('Keep my steps')
    expect(document.activeElement).toBe(heading('Your 3 steps'))
    expect(card(1).getByAltText('Your photo for this step')).toBeTruthy()
    fireEvent.click(button('Back'))
    fireEvent.click(button('Break it down'))
    expect(question()).toBeNull()
    expect(texts()).toEqual(['Whisk the eggs', 'Fry them', 'Serve'])
    breakDownAgain('Method\nToast the bread.')
    expect(question()).not.toBeNull()
  })

  test('closing the question answers neither, and it is asked again', async () => {
    open()
    await press(3, 'Delete step')
    breakDownAgain()
    act(() => (question() as HTMLDialogElement).close())
    expect(document.activeElement).toBe(button('Break it down'))
    expect(screen.getByText('Step 2 of 4')).toBeTruthy()
    fireEvent.click(button('Break it down'))
    expect(question()).not.toBeNull()
  })
})
