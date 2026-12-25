// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import * as api from '../api.ts'
import {
  action,
  addPhoto,
  button,
  card,
  FRY,
  heading,
  inTheGap,
  KEY,
  open,
  pick,
  picked,
  press,
  SERVE,
  setUp,
  TEXT,
  type,
  WHISK,
} from './test-kit.ts'
import type { Draft } from './useDraft.ts'

vi.mock('../api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  getFeed: vi.fn(async () => ({ items: [], next: null })),
  getFriends: vi.fn(),
  sendRecipe: vi.fn(),
  uploadMedia: vi.fn(),
  removeMedia: vi.fn(),
  breakdownWithAi: vi.fn(),
}))
// Needs a canvas and a video player, which jsdom lacks. media.test.ts covers it.
vi.mock('./media.ts', () => ({ prepareMedia: vi.fn() }))

const ARI: api.Person = { id: 'f1', name: 'Ari', faceKey: 'k9' }
const BO: api.Person = { id: 'f2', name: 'Bo', faceKey: null }
const CY: api.Person = { id: 'f3', name: 'Cy', faceKey: null }
const listOf = (friends: api.Person[]): api.FriendsList => ({ friends, requests: [], sent: [], invites: [] })

/** Opens the page on stage 4 with these friends to choose from. */
async function toFriends(friends = [ARI, BO, CY], over: Partial<Draft> = {}) {
  vi.mocked(api.getFriends).mockResolvedValue(listOf(friends))
  open(undefined, { stage: 4, ...over })
  await act(async () => {})
}

/** From the steps to the friends. */
async function next() {
  fireEvent.click(button('Next: choose friends'))
  await act(async () => {})
}

/** Opens the page on the steps, gives one a photo, whose preview is blob:1, and goes on to the friends. */
async function toFriendsWithPhoto(n: number, friends = [ARI]) {
  vi.mocked(api.getFriends).mockResolvedValue(listOf(friends))
  open(undefined, { recipients: ['f1'] })
  await addPhoto(n)
  await next()
}

const chip = (name: string) => button(name)
const pressed = () => screen.queryAllByRole('button', { pressed: true }).map((b) => b.textContent)
const chips = () => screen.queryAllByRole('button').filter((b) => b.hasAttribute('aria-pressed')).map((b) => b.textContent)
const sendButton = () => screen.getByRole('button', { name: /^Send( to \d+ friends)?$|^Sending$/ })
const blocked = (b: HTMLElement) => b.getAttribute('aria-disabled') === 'true'
/** The draft as saved on the device. */
function saved(): Draft {
  act(() => void window.dispatchEvent(new Event('pagehide')))
  return JSON.parse(localStorage.getItem(KEY)!)
}

/** Each send, answered by hand. `resolve` does it without act. */
let sends: { input: api.SendInput; resolve(to: api.Person[]): void; ok(to: api.Person[]): Promise<void>; fail(e: unknown): Promise<void> }[]

beforeEach(() => {
  setUp()
  vi.mocked(api.getFriends).mockReset()
  sends = []
  vi.mocked(api.sendRecipe)
    .mockReset()
    .mockImplementation(
      (input) =>
        new Promise((resolve, reject) =>
          sends.push({ input, resolve, ok: (to) => act(async () => resolve(to)), fail: (e) => act(async () => reject(e)) }),
        ),
    )
})

describe('the friends', () => {
  test('load each time the stage opens, and show with their heads', async () => {
    let arrive!: (list: api.FriendsList) => void
    vi.mocked(api.getFriends).mockReturnValue(new Promise((resolve) => (arrive = resolve)))
    open(undefined, { stage: 4 })
    expect(heading('Who gets Eggs?')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('Loading your friends')
    expect(blocked(sendButton())).toBe(true)
    await act(async () => arrive(listOf([ARI, BO])))
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByText('Pick one or more friends. Each of them can watch it once.')).toBeTruthy()
    expect(chips()).toEqual(['Ari', 'Bo'])
    expect(chip('Ari').querySelector('img.head')?.getAttribute('src')).toBe(api.faceUrl('f1', 'k9'))
    expect(chip('Bo').querySelector('img')).toBeNull()

    vi.mocked(api.getFriends).mockResolvedValue(listOf([CY]))
    fireEvent.click(button('Back'))
    expect(heading('Your 3 steps')).toBeTruthy()
    await next()
    expect(chips()).toEqual(['Cy'])
  })

  test('that fail to load say so politely, with Try again', async () => {
    vi.mocked(api.getFriends).mockRejectedValue(new api.ApiError('network'))
    open(undefined, { stage: 4 })
    const message = await screen.findByText("Can't reach Breakfast Equation. Check your connection and try again.")
    expect(message.getAttribute('aria-live')).toBe('polite')
    vi.mocked(api.getFriends).mockResolvedValue(listOf([ARI]))
    await userEvent.click(button('Try again'))
    expect(chips()).toEqual(['Ari'])
    // The button is gone, so the focus is on the heading instead of nowhere.
    expect(document.activeElement).toBe(heading('Who gets Eggs?'))
  })

  test('with none, a link leads to the Friends page', async () => {
    await toFriends([])
    expect(screen.getByText('You need a friend first.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Go to Friends' }).getAttribute('href')).toBe('/friends')
    expect(screen.queryByText(/^Pick one or more friends/)).toBeNull()
    expect(blocked(sendButton())).toBe(true)
  })
})

describe('picking', () => {
  test('a press on a friend picks them, and another lets them go', async () => {
    await toFriends()
    expect(pressed()).toEqual([])
    expect(sendButton().textContent).toBe('Send')
    expect(blocked(sendButton())).toBe(true)
    await userEvent.click(sendButton())
    expect(sends).toHaveLength(0)
    await userEvent.click(chip('Cy'))
    expect(pressed()).toEqual(['Cy'])
    expect(sendButton().textContent).toBe('Send')
    expect(blocked(sendButton())).toBe(false)
    await userEvent.click(chip('Ari'))
    expect(pressed()).toEqual(['Ari', 'Cy'])
    expect(sendButton().textContent).toBe('Send to 2 friends')
    await userEvent.click(chip('Cy'))
    expect(pressed()).toEqual(['Ari'])
    expect(saved().recipients).toEqual(['f1'])
  })

  test('Select all picks everyone, and then clears them', async () => {
    await toFriends([ARI, BO, CY], { recipients: ['f2'] })
    await userEvent.click(button('Select all'))
    expect(pressed()).toEqual(['Ari', 'Bo', 'Cy'])
    expect(sendButton().textContent).toBe('Send to 3 friends')
    await userEvent.click(button('Clear all'))
    expect(pressed()).toEqual([])
    // Picking the last one by hand counts too.
    for (const name of ['Ari', 'Bo', 'Cy']) await userEvent.click(chip(name))
    expect(button('Clear all')).toBeTruthy()
  })

  test('with one friend there is no Select all', async () => {
    await toFriends([ARI])
    expect(chips()).toEqual(['Ari'])
    expect(screen.queryByRole('button', { name: 'Select all' })).toBeNull()
  })

  test('someone who is no longer a friend is dropped, and a retry stays the same send', async () => {
    await toFriends([ARI, CY], { recipients: ['gone', 'f3'], sendId: 'id-1' })
    expect(pressed()).toEqual(['Cy'])
    expect(sendButton().textContent).toBe('Send')
    // Under a new id, Cy could get the recipe twice.
    expect(saved()).toMatchObject({ recipients: ['f3'], sendId: 'id-1' })
  })

  test('more than 50 say so and block Send', async () => {
    const many = Array.from({ length: 51 }, (_, i) => ({ id: `f${i}`, name: `Friend ${i}`, faceKey: null }))
    await toFriends(many)
    await userEvent.click(button('Select all'))
    expect(blocked(sendButton())).toBe(true)
    const why = screen.getByText('You can send to 50 friends at a time.')
    expect(why.getAttribute('aria-live')).toBe('polite')
    expect(sendButton().getAttribute('aria-describedby')).toBe(why.id)
    await userEvent.click(chip('Friend 0'))
    expect(why.textContent).toBe('')
    expect(blocked(sendButton())).toBe(false)
  })
})

describe('Send', () => {
  test('sends the recipe as it is to the friends picked', async () => {
    await toFriends([ARI, BO, CY], {
      title: ' Eggs ',
      text: `Serves 2\n${TEXT}`,
      ingredients: [
        { id: 'r1', name: ' eggs ', qty: ' 2 ', unit: '' },
        { id: 'r2', name: '\u200B', qty: '1', unit: 'cup' },
        { id: 'r3', name: 'milk', qty: '1', unit: ' cup ' },
      ],
      recipients: ['f3', 'f1'],
    })
    await userEvent.click(sendButton())
    expect(sends).toHaveLength(1)
    expect(sends[0].input).toStrictEqual({
      id: expect.stringMatching(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
      title: 'Eggs',
      ingredients: [
        { name: 'eggs', qty: '2', unit: '' },
        { name: 'milk', qty: '1', unit: 'cup' },
      ],
      steps: [
        { text: 'Whisk the eggs', action: 'whisk' },
        { text: 'Fry them', action: 'stir' },
        { text: 'Serve', action: 'serve' },
      ],
      servings: 2,
      recipientIds: ['f1', 'f3'],
    })
  })

  test.each([
    ['A line without a number', undefined],
    ['Makes 50 servings', 50],
    ['Serves 51', undefined],
    ['Serves 2.5', undefined],
  ])('%s sends servings as %s', async (line, servings) => {
    await toFriends([ARI], { text: `${line}\n${TEXT}`, recipients: ['f1'] })
    await userEvent.click(sendButton())
    expect(sends[0].input.servings).toBe(servings)
  })

  test('takes the photos along that were uploaded', async () => {
    vi.mocked(api.getFriends).mockResolvedValue(listOf([ARI]))
    open(undefined, { recipients: ['f1'] })
    await addPhoto(2)
    await pick(3)
    await act(async () => picked.shift()!.refuse(new api.PlainError('No.')))
    await next()
    await userEvent.click(sendButton())
    expect(sends[0].input.steps.map((s) => s.media)).toEqual([undefined, { key: 'k2', type: 'image' }, undefined])
  })

  test('goes once, and nothing can be changed until the answer', async () => {
    await toFriends([ARI, BO, CY], { recipients: ['f1'] })
    await userEvent.click(sendButton())
    expect(sendButton().textContent).toBe('Sending')
    expect(blocked(sendButton())).toBe(true)
    expect(document.activeElement).toBe(sendButton())
    for (const control of [sendButton(), chip('Bo'), button('Select all'), button('Back'), button('Start over')]) {
      expect(blocked(control)).toBe(true)
      await userEvent.click(control)
    }
    expect(sends).toHaveLength(1)
    expect(pressed()).toEqual(['Ari'])
    expect(heading('Who gets Eggs?')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('two presses before the page has changed are one send', async () => {
    await toFriends([ARI], { recipients: ['f1'] })
    act(() => {
      sendButton().click()
      sendButton().click()
    })
    expect(sends).toHaveLength(1)
  })
})

describe('once it is sent', () => {
  test('the page says who got it, and the draft is gone', async () => {
    await toFriends([ARI, BO, CY], { recipients: ['f1', 'f3'] })
    await userEvent.click(sendButton())
    await sends[0].ok([ARI, CY])
    expect(document.activeElement).toBe(heading('Sent to Ari and Cy.'))
    expect(screen.getByText('They get one watch.')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'You, serving a plate' }).querySelector('img')?.getAttribute('src')).toBe(api.faceUrl('u1', 'k1'))
    expect(screen.getByRole('link', { name: 'Go to feed' }).getAttribute('href')).toBe('/')
    expect(screen.queryByRole('list', { name: 'Progress' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Start over' })).toBeNull()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  test.each([
    [1, 'Sent to A.'],
    [2, 'Sent to A and B.'],
    [3, 'Sent to A, B and C.'],
    [4, 'Sent to A, B, C and D.'],
    [5, 'Sent to A, B, C and 2 others.'],
    [7, 'Sent to A, B, C and 4 others.'],
  ])('%i friends read "%s"', async (count, said) => {
    const friends = [...'ABCDEFG'].slice(0, count).map((name) => ({ id: name, name, faceKey: null }))
    await toFriends(friends, { recipients: friends.map((f) => f.id) })
    await userEvent.click(sendButton())
    await sends[0].ok(friends)
    expect(heading(said)).toBeTruthy()
  })

  async function sendPhoto() {
    await toFriendsWithPhoto(1)
    await userEvent.click(sendButton())
    await sends[0].ok([ARI])
    // Still there, for a preview of what was sent.
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
  }

  test('Send another starts an empty recipe, and lets the photos go without deleting them', async () => {
    await sendPhoto()
    await userEvent.click(button('Send another'))
    const title = screen.getByLabelText('Recipe title') as HTMLInputElement
    expect(title.value).toBe('')
    expect(document.activeElement).toBe(title)
    expect(screen.getByText('Step 1 of 4')).toBeTruthy()
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
    expect(api.removeMedia).not.toHaveBeenCalled()
  })

  test('so does leaving the page', async () => {
    await sendPhoto()
    await userEvent.click(screen.getByRole('link', { name: 'Go to feed' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Feed' })).toBeTruthy()
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
    expect(api.removeMedia).not.toHaveBeenCalled()
  })
})

describe('a send that fails', () => {
  const back = () => fireEvent.click(button('Back'))

  test('says why, politely, and can be tried again as the same send', async () => {
    await toFriends([ARI, BO], { recipients: ['f1'] })
    await userEvent.click(sendButton())
    vi.mocked(api.getFriends).mockClear()
    await sends[0].fail(new api.ApiError('network'))
    const message = screen.getByText("Can't reach Breakfast Equation. Check your connection and try again.")
    expect(message.getAttribute('aria-live')).toBe('polite')
    expect(api.getFriends).not.toHaveBeenCalled()
    expect(pressed()).toEqual(['Ari'])
    expect(document.activeElement).toBe(sendButton())
    expect(blocked(sendButton())).toBe(false)
    await userEvent.click(sendButton())
    // Emptied, so that the same words are announced again.
    expect(message.textContent).toBe('')
    expect(sends[1].input).toStrictEqual(sends[0].input)
    await sends[1].ok([ARI])
    expect(heading('Sent to Ari.')).toBeTruthy()
  })

  test('is not explained again after a look at the steps', async () => {
    await toFriends([ARI], { recipients: ['f1'] })
    await userEvent.click(sendButton())
    await sends[0].fail(new api.ApiError('network'))
    back()
    await next()
    expect(screen.queryByText(/^Can't reach/)).toBeNull()
  })

  test.each<[string, string, () => Promise<void>]>([
    ['the same send', 'a look at the steps', async () => {
      back()
      await press(1, 'Edit')
      type(1, 'Something else')
      await press(1, 'Cancel')
      await next()
    }],
    ['the same send', 'a walk back to the start', async () => {
      for (let i = 0; i < 3; i++) back()
      fireEvent.click(button('Next: ingredients'))
      fireEvent.click(button('Break it down'))
      await next()
    }],
    ['another send', 'picking another friend', () => userEvent.click(chip('Bo'))],
    ['another send', 'changing a step', async () => {
      back()
      await userEvent.selectOptions(action(1), 'Flip')
      await next()
    }],
  ])('and is tried again is %s after %s', async (which, _what, meanwhile) => {
    await toFriends([ARI, BO], { recipients: ['f1'] })
    await userEvent.click(sendButton())
    await sends[0].fail(new api.ApiError('network'))
    await meanwhile()
    await userEvent.click(sendButton())
    expect(sends[1].input.id === sends[0].input.id).toBe(which === 'the same send')
  })

  test('because someone is no longer a friend loads the list again, without them', async () => {
    await toFriends([ARI, BO], { recipients: ['f1', 'f2'] })
    await userEvent.click(sendButton())
    vi.mocked(api.getFriends).mockResolvedValue(listOf([ARI]))
    await sends[0].fail(new api.ApiError('bad_recipients'))
    const message = screen.getByText("Someone you picked isn't a friend anymore. Check the list and try again.")
    expect(message.getAttribute('aria-live')).toBe('polite')
    expect(chips()).toEqual(['Ari'])
    expect(saved()).toMatchObject({ stage: 4, recipients: ['f1'] })
    await userEvent.click(sendButton())
    expect(sends[1].input.recipientIds).toEqual(['f1'])
  })

  test('because a photo has expired goes to the steps, which say which one', async () => {
    await toFriendsWithPhoto(1)
    await userEvent.click(sendButton())
    // What is put into a polite region that is on the page already, as only that is announced.
    const announced: (string | null)[] = []
    new MutationObserver((changes) => {
      for (const { target } of changes) if ((target as Element).matches('[aria-live="polite"]')) announced.push(target.textContent)
    }).observe(document.body, { childList: true, subtree: true })
    const reason = "A step's photo or video could not be found. Attach it again."
    await sends[0].fail(new api.ApiError('bad_media', reason))
    expect(document.activeElement).toBe(heading('Your 3 steps'))
    expect(heading('Your 3 steps').parentElement!.nextElementSibling!.textContent).toBe(reason)
    expect(announced).toContain(reason)
    expect(card(1).getByText("Your photo or video wasn't kept. Add it again.")).toBeTruthy()
    expect(api.removeMedia).toHaveBeenCalledExactlyOnceWith('k1')
    // Said once: not again on the way back from the friends.
    await next()
    back()
    await act(async () => {})
    expect(screen.queryByText(reason)).toBeNull()
  })
})

describe('a send whose page is left before the answer', () => {
  const visit = async (link: string) => {
    await userEvent.click(screen.getByRole('link', { name: link }))
    await act(async () => {})
  }
  const kept = () => JSON.parse(localStorage.getItem(KEY) ?? 'null')

  /** Sends a recipe with a photo and goes to the Feed at once. */
  async function sendAndLeave() {
    await toFriendsWithPhoto(1, [ARI, BO])
    await userEvent.click(sendButton())
    await visit('Feed')
    expect(kept()).toMatchObject({ stage: 4, sendId: sends[0].input.id })
  }

  test('is not offered again once it went out', async () => {
    await sendAndLeave()
    await sends[0].ok([ARI])
    expect(kept()).toBeNull()
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
    expect(api.removeMedia).not.toHaveBeenCalled()
    await visit('Send a recipe')
    expect(screen.getByText('Step 1 of 4')).toBeTruthy()
    expect((screen.getByLabelText('Recipe title') as HTMLInputElement).value).toBe('')
  })

  test('stays as it was when it fails, and can be tried again as the same send', async () => {
    await sendAndLeave()
    await sends[0].fail(new api.ApiError('network'))
    expect(kept()).toMatchObject({ stage: 4, sendId: sends[0].input.id })
    await visit('Send a recipe')
    expect(blocked(sendButton())).toBe(false)
    await userEvent.click(sendButton())
    expect(sends[1].input).toStrictEqual(sends[0].input)
  })

  test('is still on its way when the page is opened again, which then says who got it', async () => {
    await sendAndLeave()
    await visit('Send a recipe')
    expect(sendButton().textContent).toBe('Sending')
    for (const control of [sendButton(), chip('Bo'), button('Start over')]) {
      expect(blocked(control)).toBe(true)
      await userEvent.click(control)
    }
    expect(sends).toHaveLength(1)
    await sends[0].ok([ARI])
    expect(document.activeElement).toBe(heading('Sent to Ari.'))
    expect(kept()).toBeNull()
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
  })

  test('reaches the page even just as it opens again', async () => {
    await sendAndLeave()
    const answered = inTheGap(() => sends[0].resolve([ARI]))
    screen.getByRole('link', { name: 'Send a recipe' }).click()
    await answered
    await act(async () => {})
    expect(heading('Sent to Ari.')).toBeTruthy()
    expect(kept()).toBeNull()
  })

  // A browser can take turns between drawing a page and other work, so the answer can come in the middle.
  test.each([
    ['who got it', (to: api.Person[]) => to, 'Sent to Ari.'],
    ['nothing went out', () => new api.ApiError('network'), 'Who gets Eggs?'],
  ])('reaches the page even while it is being drawn: %s', async (_what, answerWith, said) => {
    await toFriends([ARI], { recipients: ['f1'] })
    let answer!: () => void
    vi.mocked(api.sendRecipe).mockReturnValue({
      then: (ok: (to: api.Person[]) => void, failed: (e: unknown) => void) => {
        const what = answerWith([ARI])
        answer = () => (what instanceof Error ? failed(what) : ok(what))
      },
    } as Promise<api.Person[]>)
    await userEvent.click(sendButton())
    await visit('Feed')
    // The heading is made after the page has read its draft, and before its effects run.
    const make = document.createElement.bind(document)
    const making = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'h2') {
        making.mockRestore()
        answer()
      }
      return make(tag)
    })
    await visit('Send a recipe')
    expect(heading(said)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Sending' })).toBeNull()
    expect(kept() === null).toBe(said === 'Sent to Ari.')
  })

  test('says why it failed when the page is open again by then', async () => {
    await sendAndLeave()
    await visit('Send a recipe')
    await sends[0].fail(new api.ApiError('network'))
    expect(screen.getByText(/^Can't reach/)).toBeTruthy()
    expect(blocked(sendButton())).toBe(false)
  })

  test('is not offered again when the page was opened and left once more', async () => {
    await sendAndLeave()
    await visit('Send a recipe')
    await visit('Feed')
    await sends[0].ok([ARI])
    expect(kept()).toBeNull()
  })

  test('is not offered again when the answer comes just as the page goes', async () => {
    await toFriends([ARI], { recipients: ['f1'] })
    await userEvent.click(sendButton())
    // Without act, which would run React's effects at once.
    const answered = inTheGap(() => sends[0].resolve([ARI]))
    screen.getByRole('link', { name: 'Feed' }).click()
    await answered
    await act(async () => {})
    expect(screen.getByRole('heading', { level: 1, name: 'Feed' })).toBeTruthy()
    expect(kept()).toBeNull()
  })

  test('leaves another draft alone', async () => {
    await sendAndLeave()
    // Another tab has moved on to its next recipe.
    const other = { ...kept(), title: 'Ham', sendId: null }
    localStorage.setItem(KEY, JSON.stringify(other))
    await sends[0].ok([ARI])
    expect(kept()).toEqual(other)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
  })
})

describe('a kept draft', () => {
  const marked = [WHISK, { ...FRY, media: true }, SERVE]

  test('on stage 4 opens on the steps when a photo is gone, so that it is not left out without a word', async () => {
    vi.mocked(api.getFriends).mockResolvedValue(listOf([ARI]))
    open(marked, { stage: 4, recipients: ['f1'] })
    await act(async () => {})
    expect(heading('Your 3 steps')).toBeTruthy()
    expect(screen.getByText('Step 3 of 4')).toBeTruthy()
    expect(card(2).getByText("Your photo or video wasn't kept. Add it again.")).toBeTruthy()
    // As with any kept draft, the page keeps the focus where it is.
    expect(document.activeElement).toBe(document.body)
    // Having read that, the person can go on without it.
    await next()
    await userEvent.click(sendButton())
    expect(sends[0].input.steps.map((s) => s.media)).toEqual([undefined, undefined, undefined])
  })

  test('opens on an earlier stage if it was kept there', () => {
    open(marked, { stage: 2 })
    expect(heading('Ingredients for Eggs')).toBeTruthy()
  })

  test('on stage 4 stays there while it is sent, as nothing can be changed there before the answer', async () => {
    vi.mocked(api.getFriends).mockResolvedValue(listOf([ARI]))
    open(marked, { recipients: ['f1'] })
    await next()
    await userEvent.click(sendButton())
    await userEvent.click(screen.getByRole('link', { name: 'Feed' }))
    await userEvent.click(screen.getByRole('link', { name: 'Send a recipe' }))
    expect(heading('Who gets Eggs?')).toBeTruthy()
    expect(sendButton().textContent).toBe('Sending')
  })

  test('on stage 4 opens there when its photos are still in the page', async () => {
    await toFriendsWithPhoto(2)
    await userEvent.click(screen.getByRole('link', { name: 'Feed' }))
    await userEvent.click(screen.getByRole('link', { name: 'Send a recipe' }))
    expect(heading('Who gets Eggs?')).toBeTruthy()
  })
})
