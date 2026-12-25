// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import * as api from '../api.ts'
import { ARI, blocked, BO, button, chip, CY, heading, listOf, next, open, pressed, savedDraft, sendButton, sends, setUp, setUpSends, toFriends } from './test-kit.ts'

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

const chips = () => screen.queryAllByRole('button').filter((b) => b.hasAttribute('aria-pressed')).map((b) => b.textContent)

beforeEach(() => {
  setUp()
  setUpSends()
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

  test('load again when a send was refused, as someone is no longer a friend', async () => {
    await toFriends([ARI, BO], { recipients: ['f1', 'f2'] })
    await userEvent.click(sendButton())
    vi.mocked(api.getFriends).mockResolvedValue(listOf([ARI]))
    await sends[0].fail(new api.ApiError('bad_recipients'))
    const message = screen.getByText("Someone you picked isn't a friend anymore. Check the list and try again.")
    expect(message.getAttribute('aria-live')).toBe('polite')
    expect(chips()).toEqual(['Ari'])
    expect(savedDraft()).toMatchObject({ stage: 4, recipients: ['f1'] })
    await userEvent.click(sendButton())
    expect(sends[1].input.recipientIds).toEqual(['f1'])
  })

  test('that fail to load again after that say so too, with Try again', async () => {
    await toFriends([ARI, BO], { recipients: ['f1', 'f2'] })
    await userEvent.click(sendButton())
    vi.mocked(api.getFriends).mockRejectedValue(new api.ApiError('network'))
    await sends[0].fail(new api.ApiError('bad_recipients'))
    expect(screen.getByText(/^Someone you picked/)).toBeTruthy()
    expect(screen.getByText(/^Can't reach/).getAttribute('aria-live')).toBe('polite')
    // The old list can't be sent to again.
    expect(chips()).toEqual([])
    expect(blocked(sendButton())).toBe(true)
    expect(document.activeElement).toBe(sendButton())
    vi.mocked(api.getFriends).mockResolvedValue(listOf([ARI]))
    await userEvent.click(button('Try again'))
    expect(screen.queryByText(/^Can't reach/)).toBeNull()
    expect(pressed()).toEqual(['Ari'])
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
    expect(savedDraft().recipients).toEqual(['f1'])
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

  test('someone who is no longer a friend is dropped, from the last attempt too', async () => {
    await toFriends([ARI, CY], { recipients: ['gone', 'f3'], attempt: { id: 'id-1', recipe: '{}', media: '[]', to: ['f3', 'gone'] } })
    expect(pressed()).toEqual(['Cy'])
    expect(sendButton().textContent).toBe('Send')
    expect(savedDraft()).toMatchObject({ recipients: ['f3'], attempt: { id: 'id-1', to: ['f3'] } })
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
