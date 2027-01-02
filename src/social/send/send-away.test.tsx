// @vitest-environment jsdom
// What becomes of a send and its draft away from the page: once it is left, loaded anew or open in another tab.
import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import * as api from '../api.ts'
import type { Auth } from '../auth-context.ts'
import {
  ARI,
  blocked,
  BO,
  button,
  card,
  chip,
  CY,
  FRY,
  heading,
  inTheGap,
  KEY,
  listOf,
  ME,
  next,
  open,
  page,
  pick,
  prepared,
  press,
  pressed,
  savedDraft,
  sendButton,
  sends,
  SERVE,
  setUp,
  setUpSends,
  toFriends,
  toFriendsWithPhoto,
  visit,
  WHISK,
} from './test-kit.ts'
import type { Draft } from './useDraft.ts'

vi.mock('../api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  getFeed: vi.fn(async () => ({ items: [], next: null })),
  getInbox: vi.fn(async () => []),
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

describe('a send whose page is left before the answer', () => {
  const kept = () => JSON.parse(localStorage.getItem(KEY) ?? 'null')

  /** Sends a recipe with a photo and goes to the Feed at once. */
  async function sendAndLeave() {
    await toFriendsWithPhoto(1, [ARI, BO])
    await userEvent.click(sendButton())
    await visit('Feed')
    expect(kept()).toMatchObject({ stage: 4, attempt: { id: sends[0].input.id } })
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
    expect(kept()).toMatchObject({ stage: 4, attempt: { id: sends[0].input.id } })
    await visit('Send a recipe')
    expect(blocked(sendButton())).toBe(false)
    await userEvent.click(sendButton())
    expect(sends[1].input).toStrictEqual(sends[0].input)
  })

  const toasts = () => Array.from(document.querySelectorAll('.toasts li'))

  test('a send that fails after leaving the Send page shows a toast on any page with a link to Send, once', async () => {
    await sendAndLeave()
    await sends[0].fail(new api.ApiError('network'))
    expect(toasts()).toHaveLength(1)
    expect(toasts()[0].querySelector('p')!.textContent).toBe("Your recipe to Ari didn't send.")
    await userEvent.click(screen.getByRole('link', { name: 'Try again' }))
    await act(async () => {})
    // The Send page still says why, and the toast is not shown again.
    expect(heading('Who gets Eggs?')).toBeTruthy()
    expect(screen.getByText(/^Can't reach/)).toBeTruthy()
    expect(toasts()).toHaveLength(0)
    await visit('Feed')
    await visit('Send a recipe')
    expect(toasts()).toHaveLength(0)
  })

  test('the toast names the first friend and counts the others', async () => {
    await toFriends([ARI, BO, CY], { recipients: ['f1', 'f2', 'f3'] })
    await userEvent.click(sendButton())
    await visit('Feed')
    await sends[0].fail(new api.ApiError('network'))
    expect(toasts().map((t) => t.querySelector('p')!.textContent)).toEqual(["Your recipe to Ari and 2 others didn't send."])
  })

  test('a send that fails while its page is open shows no toast', async () => {
    await toFriends([ARI], { recipients: ['f1'] })
    await userEvent.click(sendButton())
    await sends[0].fail(new api.ApiError('network'))
    expect(screen.getByText(/^Can't reach/)).toBeTruthy()
    expect(toasts()).toHaveLength(0)
  })

  test('a send that goes out after leaving the Send page shows no toast', async () => {
    await sendAndLeave()
    await sends[0].ok([ARI])
    expect(toasts()).toHaveLength(0)
  })

  test('fails after its sender signed out and someone else signed in: no toast for them, and the sender still hears why', async () => {
    const view = await toFriends([ARI], { recipients: ['f1'] })
    await userEvent.click(sendButton())
    await visit('Feed')
    view.rerender(page({ status: 'signed_out', me: null }))
    await act(async () => {})
    view.rerender(page({ me: { ...ME, id: 'u2', name: 'Bea' } }))
    await act(async () => {})
    expect(screen.getByRole('heading', { level: 1, name: 'Feed' })).toBeTruthy()
    await sends[0].fail(new api.ApiError('network'))
    expect(toasts()).toHaveLength(0)
    view.rerender(page())
    await act(async () => {})
    expect(toasts()).toHaveLength(0)
    await visit('Send a recipe')
    expect(heading('Who gets Eggs?')).toBeTruthy()
    expect(screen.getByText(/^Can't reach/)).toBeTruthy()
  })

  test('says once why it failed when the page opens again', async () => {
    await sendAndLeave()
    await sends[0].fail(new api.ApiError('network'))
    await visit('Send a recipe')
    expect(heading('Who gets Eggs?')).toBeTruthy()
    expect(screen.getByText(/^Can't reach/)).toBeTruthy()
    expect(pressed()).toEqual(['Ari'])
    await visit('Feed')
    await visit('Send a recipe')
    expect(screen.queryByText(/^Can't reach/)).toBeNull()
  })

  test('says nothing of that failure after a new press of Send', async () => {
    await sendAndLeave()
    await sends[0].fail(new api.ApiError('network'))
    await visit('Send a recipe')
    await userEvent.click(sendButton())
    expect(sends[1].input.id).toBe(sends[0].input.id)
    expect(screen.queryByText(/^Can't reach/)).toBeNull()
    await visit('Feed')
    await visit('Send a recipe')
    expect(sendButton().textContent).toBe('Sending')
    expect(screen.queryByText(/^Can't reach/)).toBeNull()
  })

  test('opens on the steps when it failed because a photo has expired, and they say which one', async () => {
    await sendAndLeave()
    const reason = "A step's photo or video could not be found. Attach it again."
    await sends[0].fail(new api.ApiError('bad_media', reason))
    await visit('Send a recipe')
    expect(heading('Your 3 steps')).toBeTruthy()
    expect(screen.getByText(reason)).toBeTruthy()
    expect(card(1).getByText("Your photo or video wasn't kept. Add it again.")).toBeTruthy()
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
    expect(screen.queryAllByText(/^Can't reach/)).toHaveLength(said === 'Sent to Ari.' ? 0 : 1)
    await visit('Feed')
    await visit('Send a recipe')
    expect(screen.queryByText(/^Can't reach/)).toBeNull()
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
    await toFriendsWithPhoto(1)
    await userEvent.click(sendButton())
    // Without act, which would run React's effects at once.
    const answered = inTheGap(() => sends[0].resolve([ARI]))
    screen.getByRole('link', { name: 'Feed' }).click()
    await answered
    await act(async () => {})
    expect(screen.getByRole('heading', { level: 1, name: 'Feed' })).toBeTruthy()
    expect(kept()).toBeNull()
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
    expect(api.removeMedia).not.toHaveBeenCalled()
  })

  test.each<[string, Partial<Auth>]>([
    ['the sender signs out', { status: 'signed_out', me: null }],
    ['someone else signs in', { me: { ...ME, id: 'u2', name: 'Bea' } }],
  ])('is only taken off the draft of its sender when %s meanwhile', async (_what, auth) => {
    const view = await toFriendsWithPhoto(1)
    await userEvent.click(sendButton())
    const theirs = JSON.stringify({ ...savedDraft(), title: 'Ham', attempt: null })
    localStorage.setItem('be-send-draft:u2', theirs)
    view.rerender(page(auth))
    await act(async () => {})
    expect(screen.queryByRole('button', { name: 'Sending' })).toBeNull()
    expect(kept()).toMatchObject({ title: 'Eggs', attempt: { id: sends[0].input.id } })
    await sends[0].ok([ARI])
    expect(screen.queryByRole('heading', { name: /^Sent/ })).toBeNull()
    expect(kept()).toBeNull()
    expect(localStorage.getItem('be-send-draft:u2')).toBe(theirs)
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
    expect(api.removeMedia).not.toHaveBeenCalled()
  })

  test.each<[string, (sent: Draft) => Partial<Draft>]>([
    ['the next recipe', () => ({ title: 'Ham', attempt: null })],
    ['the next recipe after a try', ({ attempt }) => ({ title: 'Ham', attempt: { ...attempt!, id: 'id-2', recipe: attempt!.recipe.replace('Eggs', 'Ham') } })],
    ['a change of this one', () => ({ title: 'Eggs on toast' })],
    ['another friend for it', () => ({ recipients: ['f1', 'f2'] })],
    ['a step of it that is being changed', () => ({ stage: 3, steps: [{ ...WHISK, media: true, edit: 'Beat the eggs' }, FRY, SERVE] })],
  ])('leaves %s alone, from another tab', async (_what, change) => {
    await sendAndLeave()
    const other = { ...kept(), ...change(kept()) }
    localStorage.setItem(KEY, JSON.stringify(other))
    await sends[0].ok([ARI])
    expect(kept()).toEqual(other)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
  })
})

describe('with the page open in another tab', () => {
  /** Has the other tab save this change of the draft, or remove it, which the browser tells this one. */
  async function otherTab(change: Partial<Draft> | null) {
    if (change) localStorage.setItem(KEY, JSON.stringify({ ...savedDraft(), ...change }))
    else localStorage.removeItem(KEY)
    await act(async () => void window.dispatchEvent(new StorageEvent('storage', { key: KEY })))
  }

  test('a recipe that went out there is not offered here', async () => {
    await toFriends([ARI], { recipients: ['f1'] })
    await otherTab(null)
    expect(screen.getByText('Step 1 of 4')).toBeTruthy()
    expect((screen.getByLabelText('Recipe title') as HTMLInputElement).value).toBe('')
  })

  test('going on to the friends there does not leave out a photo that is uploading here', async () => {
    open()
    await pick(1)
    await prepared()
    await otherTab({ stage: 4 })
    expect(heading('Your 3 steps')).toBeTruthy()
  })

  test.each<[string, Partial<Draft>, string]>([
    ['a change of the recipe', { stage: 1, title: 'Eggs on toast' }, 'Recipe'],
    ['another friend picked', { recipients: ['f1', 'f2'] }, 'Who gets Eggs?'],
  ])('%s there during the send is not taken away with what went out', async (_what, change, said) => {
    await toFriends([ARI, BO], { recipients: ['f1'] })
    await userEvent.click(sendButton())
    await otherTab(change)
    await sends[0].ok([ARI])
    expect(heading('Sent to Ari.')).toBeTruthy()
    expect(savedDraft()).toMatchObject(change)
    await userEvent.click(button('Send another'))
    expect(heading(said)).toBeTruthy()
  })

  test('Start over there is not undone when the send from here fails on an expired photo', async () => {
    await toFriendsWithPhoto(1)
    await userEvent.click(sendButton())
    // Saved, so that this tab has nothing of its own to keep.
    expect(savedDraft().attempt!.id).toBe(sends[0].input.id)
    await otherTab(null)
    await sends[0].fail(new api.ApiError('bad_media'))
    expect(screen.getByText('Step 1 of 4')).toBeTruthy()
    expect((screen.getByLabelText('Recipe title') as HTMLInputElement).value).toBe('')
    expect(localStorage.getItem(KEY)).toBeNull()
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

  test('whose photo is gone takes any other for the one it sent last', async () => {
    const attempt = { id: 'id-1', recipe: '{}', media: '[null,"k2",null]', to: ['f1'] }
    open(marked, { attempt })
    await press(2, 'Dismiss')
    expect(savedDraft().attempt).toEqual({ ...attempt, media: null })
  })

  test('whose photo is still in the page knows which one it sent last', async () => {
    await toFriendsWithPhoto(2)
    await userEvent.click(sendButton())
    await sends[0].fail(new api.ApiError('network'))
    await visit('Feed')
    await visit('Send a recipe')
    fireEvent.click(button('Back'))
    expect(savedDraft().attempt).toMatchObject({ id: sends[0].input.id, media: '[null,"k2",null]' })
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
