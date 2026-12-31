// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import * as api from '../api.ts'
import {
  action,
  addPhoto,
  ARI,
  blocked,
  BO,
  button,
  card,
  chip,
  CY,
  heading,
  KEY,
  listOf,
  next,
  open,
  page,
  pick,
  picked,
  prepared,
  press,
  pressed,
  sendButton,
  sends,
  setUp,
  setUpSends,
  TEXT,
  toFriends,
  toFriendsWithPhoto,
  type,
  uploads,
  visit,
} from './test-kit.ts'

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

beforeEach(() => {
  setUp()
  setUpSends()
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
    ['Serves 1', 1],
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

  test('has its id on the device before anything else can happen', async () => {
    await toFriends([ARI], { recipients: ['f1'] })
    await userEvent.click(sendButton())
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject({ attempt: { id: sends[0].input.id } })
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
    [0, 'Sent.'],
    [1, 'Sent to A.'],
    [2, 'Sent to A and B.'],
    [3, 'Sent to A, B and C.'],
    [4, 'Sent to A, B, C and D.'],
    [5, 'Sent to A, B, C and 2 others.'],
    [7, 'Sent to A, B, C and 4 others.'],
  ])('%i friends read "%s"', async (count, said) => {
    const friends = [...'ABCDEFG'].map((name) => ({ id: name, name, faceKey: null }))
    await toFriends(friends, { recipients: ['A'] })
    await userEvent.click(sendButton())
    // The Worker names those who are friends by then, which can be nobody after a lost answer.
    await sends[0].ok(friends.slice(0, count))
    expect(heading(said)).toBeTruthy()
  })

  const viewer = () => screen.getByRole('dialog', { name: 'Eggs' })
  const inViewer = () => within(viewer())

  test('Preview plays what was sent, with its photos, and no more calls', async () => {
    await toFriendsWithPhoto(2)
    await userEvent.click(sendButton())
    await sends[0].ok([ARI])
    const calls = () => [api.sendRecipe, api.uploadMedia, api.getFriends].map((f) => vi.mocked(f).mock.calls.length)
    const before = calls()
    await userEvent.click(button('Preview what they see'))
    expect(inViewer().getByText('Step 1 of 3')).toBeTruthy()
    expect(inViewer().getByText('You')).toBeTruthy()
    expect(inViewer().getByText("Preview. Doesn't use their watch.")).toBeTruthy()
    expect(inViewer().getByRole('img', { name: 'You, whisk' }).querySelector('img')?.getAttribute('src')).toBe(api.faceUrl('u1', 'k1'))
    await userEvent.click(inViewer().getByRole('button', { name: 'Next step' }))
    expect(inViewer().getByRole('heading', { level: 2 }).textContent).toBe('Fry them')
    expect(inViewer().getByRole('img', { name: 'Photo the sender added for this step' }).getAttribute('src')).toBe('blob:1')
    await userEvent.click(inViewer().getByRole('button', { name: 'Next step' }))
    await userEvent.click(inViewer().getByRole('button', { name: 'Close preview' }))
    expect(screen.queryByRole('dialog', { name: 'Eggs' })).toBeNull()
    expect(document.activeElement).toBe(button('Preview what they see'))
    expect(calls()).toEqual(before)
    // Still there for another look.
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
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

  test("the next recipe's photos stay through a look at the Feed", async () => {
    await sendPhoto()
    await userEvent.click(button('Send another'))
    fireEvent.change(screen.getByLabelText('Recipe'), { target: { value: TEXT } })
    fireEvent.click(button('Next: ingredients'))
    fireEvent.click(button('Break it down'))
    await addPhoto(1, 1)
    await visit('Feed')
    await visit('Send a recipe')
    expect(card(1).getByAltText('Your photo for this step').getAttribute('src')).toBe('blob:2')
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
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

describe('trying again after a lost answer', () => {
  const back = () => fireEvent.click(button('Back'))
  /** Saves another text for the first step. */
  async function rewrite(text: string) {
    await press(1, 'Edit')
    type(1, text)
    await press(1, 'Save')
  }
  /** Goes from the friends to an earlier stage, does this there, and comes back. */
  const at = (stage: 1 | 2 | 3, there: () => unknown) => async () => {
    for (let i = 4; i > stage; i--) back()
    await there()
    if (stage === 1) fireEvent.click(button('Next: ingredients'))
    if (stage < 3) fireEvent.click(button('Break it down'))
    await next()
  }
  const loseAnswer = async () => {
    await userEvent.click(sendButton())
    await sends.at(-1)!.fail(new api.ApiError('network'))
  }
  /** What the last two sends had in common. */
  function compared() {
    const [{ id, ...before }, { id: idAfter, ...after }] = sends.slice(-2).map((s) => s.input)
    return { sameId: idAfter === id, sameContent: JSON.stringify(after) === JSON.stringify(before) }
  }

  test.each<[string, () => Promise<unknown>]>([
    ['a look at the steps', at(3, async () => {
      await press(1, 'Edit')
      type(1, 'Something else')
      await press(1, 'Cancel')
    })],
    ['a walk back to the start', at(1, () => {})],
    ['a friend tapped by mistake', async () => {
      await userEvent.click(chip('Cy'))
      await userEvent.click(chip('Cy'))
    }],
    ['a friend taken off and picked again', async () => {
      await userEvent.click(chip('Ari'))
      await userEvent.click(chip('Ari'))
    }],
    ['a word changed and changed back', at(3, async () => {
      await rewrite('Beat the eggs')
      await rewrite('Whisk the eggs')
    })],
    ['an action changed and changed back', at(3, async () => {
      await userEvent.selectOptions(action(1), 'Flip')
      await userEvent.selectOptions(action(1), 'Whisk')
    })],
    ['an empty ingredient row added', at(2, () => userEvent.click(button('Add ingredient')))],
    ['an ingredient row added and removed', at(2, async () => {
      await userEvent.click(button('Add ingredient'))
      await userEvent.click(button('Remove ingredient 3'))
    })],
  ])('is the same send after %s', async (_what, meanwhile) => {
    await toFriends([ARI, BO, CY], { recipients: ['f1', 'f2'] })
    await loseAnswer()
    await meanwhile()
    await userEvent.click(sendButton())
    expect(compared()).toEqual({ sameId: true, sameContent: true })
  })

  test.each<[string, () => Promise<unknown>]>([
    ['a changed word', at(3, () => rewrite('Beat the eggs'))],
    ['another action', at(3, () => userEvent.selectOptions(action(1), 'Flip'))],
    ['another title', at(1, () => fireEvent.change(screen.getByLabelText('Recipe title'), { target: { value: 'Omelet' } }))],
    ['a changed ingredient', at(2, () => fireEvent.change(screen.getAllByLabelText('Quantity')[0], { target: { value: '3' } }))],
    ['a friend added', () => userEvent.click(chip('Cy'))],
    ['a friend taken off', () => userEvent.click(chip('Bo'))],
    ['a friend picked in place of another', async () => {
      await userEvent.click(chip('Bo'))
      await userEvent.click(chip('Cy'))
    }],
  ])('is another send after %s', async (_what, meanwhile) => {
    await toFriends([ARI, BO, CY], { recipients: ['f1', 'f2'] })
    await loseAnswer()
    await meanwhile()
    await userEvent.click(sendButton())
    expect(compared()).toEqual({ sameId: false, sameContent: false })
  })

  test('is the same send without someone who is no longer a friend, as the others may have it', async () => {
    await toFriends([ARI, BO], { recipients: ['f1', 'f2'] })
    await loseAnswer()
    vi.mocked(api.getFriends).mockResolvedValue(listOf([ARI]))
    await at(3, () => {})()
    expect(pressed()).toEqual(['Ari'])
    await userEvent.click(sendButton())
    expect(sends[1].input.recipientIds).toEqual(['f1'])
    expect(compared().sameId).toBe(true)
  })

  test.each<[string, () => Promise<unknown>]>([
    ['taken off', async () => {
      back()
      await press(1, 'Remove')
    }],
    ['taken off after a look at the Feed', async () => {
      await visit('Feed')
      await visit('Send a recipe')
      back()
      await press(1, 'Remove')
    }],
    ['changed', async () => {
      back()
      await press(1, 'Remove')
      await addAnotherPhoto()
    }],
    // Not ready is not the same as gone.
    ['changed, and a look at the Feed while it uploads', async () => {
      back()
      await press(1, 'Remove')
      await pick(1)
      await prepared()
      await visit('Feed')
      await visit('Send a recipe')
      await uploads[1].answer('another')
    }],
  ])('is another send with the photo %s', async (_what, meanwhile) => {
    await toFriendsWithPhoto(1)
    await loseAnswer()
    await meanwhile()
    await next()
    await userEvent.click(sendButton())
    expect(compared()).toEqual({ sameId: false, sameContent: false })
  })

  /** A second photo for the first step, under a key of its own. */
  async function addAnotherPhoto() {
    await pick(1)
    await prepared()
    await uploads[1].answer('another')
  }

  describe('and a reload, which loses the photo', () => {
    beforeEach(async () => {
      await toFriendsWithPhoto(1)
      await loseAnswer()
      cleanup()
      render(page())
      expect(card(1).getByText("Your photo or video wasn't kept. Add it again.")).toBeTruthy()
    })

    test.each<[string, () => Promise<unknown>]>([
      ['without it', async () => {}],
      ['once its note is dismissed', () => press(1, 'Dismiss')],
      ['with a photo added again', addAnotherPhoto],
      ['with a photo added again and a look at the Feed', async () => {
        await addAnotherPhoto()
        await visit('Feed')
        await visit('Send a recipe')
      }],
    ])('is the same send %s', async (_what, meanwhile) => {
      await meanwhile()
      await next()
      await userEvent.click(sendButton())
      expect(compared()).toEqual({ sameId: true, sameContent: false })
    })

    test('is another send once the photo that was then sent is taken off', async () => {
      await addAnotherPhoto()
      await next()
      await loseAnswer()
      back()
      await press(1, 'Remove')
      await next()
      await userEvent.click(sendButton())
      expect(compared()).toEqual({ sameId: false, sameContent: false })
    })
  })
})
