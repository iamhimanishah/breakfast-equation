// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useEffect, useState } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import * as api from './api.ts'
import { AuthContext } from './auth-context.ts'
import { AppRoutes } from './SocialApp.tsx'

vi.mock('./api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  getFriends: vi.fn(),
  createInvite: vi.fn(),
  cancelInvite: vi.fn(),
  acceptFriend: vi.fn(),
  removeFriend: vi.fn(),
  openInvite: vi.fn(),
}))

const DAY = 86_400_000
const CODE = 'abcdefghijklmnopqrstuv'
const NEW_CODE = 'ABCDEFGHIJKLMNOPQRSTUV'
const ARI: api.Person = { id: 'f1', name: 'Ari', faceKey: 'k9' }
const BO: api.Person = { id: 'r1', name: 'Bo', faceKey: null }
const ME: api.Me = { id: 'u1', name: 'Maya', faceKey: null, onboarded: true, friendsCount: 1, requestCount: 1 }
const DEE: api.Person = { id: 's1', name: 'Dee', faceKey: null }
const EMPTY: api.FriendsList = { friends: [], requests: [], sent: [], invites: [] }

const invite = (code: string, name: string, left: number): api.Invite => ({
  code,
  name,
  createdAt: Date.now() - (14 * DAY - left),
  expiresAt: Date.now() + left,
})
const LIST: api.FriendsList = { friends: [ARI], requests: [BO], sent: [], invites: [invite(CODE, 'Cy', 3.5 * DAY)] }

let me: api.Me = ME

function Harness({ path }: { path: string }) {
  const [current, setMe] = useState(ME)
  useEffect(() => {
    me = current
  }, [current])
  return (
    <AuthContext
      value={{ status: 'signed_in', me: current, error: null, retry: vi.fn(), signedIn: vi.fn(), setMe, signOut: vi.fn() }}
    >
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthContext>
  )
}

async function mount(list: api.FriendsList = LIST, path = '/friends') {
  vi.mocked(api.getFriends).mockResolvedValue(list)
  render(<Harness path={path} />)
  await screen.findByRole('heading', { level: 2, name: 'Your friends' })
}

const button = (name: string) => screen.getByRole('button', { name })
const main = () => within(screen.getByRole('main'))

beforeEach(() => {
  for (const fn of [api.getFriends, api.createInvite, api.cancelInvite, api.acceptFriend, api.removeFriend, api.openInvite]) vi.mocked(fn).mockReset()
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
  Reflect.deleteProperty(navigator, 'clipboard')
})

test('renders the friends, requests and invites from the API', async () => {
  await mount()
  expect(screen.getByRole('heading', { level: 1, name: 'Friends' })).toBeTruthy()
  expect(screen.getByText('1 friend. Only friends can receive your recipes.')).toBeTruthy()
  expect(screen.getByRole('heading', { level: 2, name: 'Requests' })).toBeTruthy()
  expect(main().getByText('Bo')).toBeTruthy()
  expect(screen.getByText('Wants to swap breakfast recipes')).toBeTruthy()
  expect(button('Accept Bo')).toBeTruthy()
  expect(button('Decline Bo')).toBeTruthy()
  expect(main().getByText('Ari')).toBeTruthy()
  expect(screen.getByText('Can receive recipes')).toBeTruthy()
  expect(button('Remove Ari')).toBeTruthy()
  expect(screen.getByRole('heading', { level: 2, name: 'Invites' })).toBeTruthy()
  expect(main().getByText('Cy')).toBeTruthy()
  expect(screen.getByText('Expires in 4 days')).toBeTruthy()
  expect(screen.getByText('Pending invite')).toBeTruthy()
  expect(button('Cancel invite for Cy')).toBeTruthy()
  // Ari's head is the face image; Bo has none, so the blueberry.
  expect(document.querySelector(`img.head[src="${api.faceUrl('f1', 'k9')}"]`)).not.toBeNull()
})

test('an invite with under a day left expires today', async () => {
  await mount({ ...EMPTY, invites: [invite(CODE, 'Cy', 2 * 3_600_000)] })
  expect(screen.getByText('Expires today')).toBeTruthy()
})

test('with no friends and no invites it shows the empty state and no Requests section', async () => {
  await mount(EMPTY)
  expect(screen.getByText('0 friends. Only friends can receive your recipes.')).toBeTruthy()
  // Its own card, not a list: the list reset (padding 0) must not reach the empty state's padding.
  const card = screen.getByText('Invite a friend to start swapping breakfasts.').closest('.card')!
  expect(card.classList.contains('empty')).toBe(true)
  expect(card.classList.contains('friends-list')).toBe(false)
  expect(screen.queryByRole('heading', { name: 'Requests' })).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Invites' })).toBeNull()
})

test('Make link calls createInvite and shows the link with Copy link', async () => {
  vi.mocked(api.createInvite).mockResolvedValue(invite(NEW_CODE, 'Dee', 14 * DAY))
  await mount()
  await userEvent.click(button('Invite a friend'))
  await userEvent.type(screen.getByLabelText('Name'), 'Dee')
  vi.mocked(api.getFriends).mockResolvedValue({ ...LIST, invites: [invite(NEW_CODE, 'Dee', 14 * DAY), ...LIST.invites] })
  await userEvent.click(button('Make link'))
  expect(api.createInvite).toHaveBeenCalledWith('Dee')
  const field = (await screen.findByLabelText('Invite link for Dee')) as HTMLInputElement
  expect(field.value).toBe(`${window.location.origin}/invite/${NEW_CODE}`)
  expect(field.readOnly).toBe(true)
  expect(button('Copy link')).toBeTruthy()
  expect(screen.getByText('Send it to them yourself. It works once and expires in 14 days.')).toBeTruthy()
  expect(await screen.findByText('Expires in 14 days')).toBeTruthy()
})

async function makeLink() {
  vi.mocked(api.createInvite).mockResolvedValue(invite(NEW_CODE, 'Dee', 14 * DAY))
  await mount()
  await userEvent.click(button('Invite a friend'))
  await userEvent.type(screen.getByLabelText('Name'), 'Dee')
  await userEvent.click(button('Make link'))
  return (await screen.findByLabelText('Invite link for Dee')) as HTMLInputElement
}

test('Copy link writes the link to the clipboard and shows Copied', async () => {
  const field = await makeLink()
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  // fireEvent, since userEvent puts its own clipboard in place.
  fireEvent.click(button('Copy link'))
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy()
  expect(writeText).toHaveBeenCalledWith(field.value)
})

test.each([
  ['no clipboard', undefined],
  ['a refused clipboard', { writeText: () => Promise.reject(new Error('denied')) }],
])('with %s, Copy link selects the field and shows the hint', async (_why, clipboard) => {
  const field = await makeLink()
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
  fireEvent.click(button('Copy link'))
  const hint = await screen.findByText('Press Ctrl+C or Cmd+C to copy')
  expect(hint.closest('[aria-live="polite"]')).not.toBeNull()
  expect(document.activeElement).toBe(field)
  expect(field.selectionStart).toBe(0)
  expect(field.selectionEnd).toBe(field.value.length)
  expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()
})

test('the 429 message shows near the form', async () => {
  vi.mocked(api.createInvite).mockRejectedValue(new api.ApiError('too_many_invites'))
  await mount()
  await userEvent.click(button('Invite a friend'))
  await userEvent.type(screen.getByLabelText('Name'), 'Dee')
  await userEvent.click(button('Make link'))
  const message = await screen.findByText('You have 20 open invites. Cancel one to make another.')
  expect(message.closest('[aria-live="polite"]')).not.toBeNull()
})

test('Accept calls the API, moves them to Your friends and clears the badge', async () => {
  vi.mocked(api.acceptFriend).mockResolvedValue(BO)
  await mount()
  expect(screen.getByRole('link', { name: 'Friends, 1 request' })).toBeTruthy()
  vi.mocked(api.getFriends).mockResolvedValue({ ...LIST, friends: [ARI, BO], requests: [] })
  await userEvent.click(button('Accept Bo'))
  expect(api.acceptFriend).toHaveBeenCalledWith('r1')
  expect(await screen.findByRole('button', { name: 'Remove Bo' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Requests' })).toBeNull()
  expect(screen.getByText('2 friends. Only friends can receive your recipes.')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Friends' }).querySelector('.badge')).toBeNull()
  await vi.waitFor(() => expect(me).toMatchObject({ requestCount: 0, friendsCount: 2 }))
})

test('Decline calls the API and drops the request', async () => {
  vi.mocked(api.removeFriend).mockResolvedValue(undefined)
  await mount()
  vi.mocked(api.getFriends).mockResolvedValue({ ...LIST, requests: [] })
  await userEvent.click(button('Decline Bo'))
  expect(api.removeFriend).toHaveBeenCalledWith('r1')
  await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'Requests' })).toBeNull())
  expect(main().queryByText('Bo')).toBeNull()
  await vi.waitFor(() => expect(me.requestCount).toBe(0))
})

test('the Remove dialog: Cancel does nothing and returns focus, Remove calls removeFriend', async () => {
  vi.mocked(api.removeFriend).mockResolvedValue(undefined)
  await mount()
  await userEvent.click(button('Remove Ari'))
  const dialog = within(screen.getByRole('dialog', { name: 'Remove Ari?' }))
  expect(dialog.getByText("You'll stop seeing each other's shares. They won't be told.")).toBeTruthy()
  await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.removeFriend).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(button('Remove Ari'))

  await userEvent.click(button('Remove Ari'))
  vi.mocked(api.getFriends).mockResolvedValue({ ...LIST, friends: [] })
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }))
  expect(api.removeFriend).toHaveBeenCalledWith('f1')
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Remove Ari' })).toBeNull())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Your friends' }))
})

test('a failed removal shows the error in the dialog', async () => {
  vi.mocked(api.removeFriend).mockRejectedValue(new api.ApiError('network'))
  await mount()
  await userEvent.click(button('Remove Ari'))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }))
  const message = await within(screen.getByRole('dialog')).findByText("Can't reach Breakfast Equation. Check your connection and try again.")
  // Polite, like the page's other errors: focus stays on the dialog's buttons.
  expect(message.closest('[aria-live="polite"]')).not.toBeNull()
  expect(within(screen.getByRole('dialog')).queryByRole('alert')).toBeNull()
})

test('Cancel invite calls cancelInvite and drops the row', async () => {
  vi.mocked(api.cancelInvite).mockResolvedValue(undefined)
  await mount()
  vi.mocked(api.getFriends).mockResolvedValue({ ...LIST, invites: [] })
  await userEvent.click(button('Cancel invite for Cy'))
  expect(api.cancelInvite).toHaveBeenCalledWith(CODE)
  await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'Invites' })).toBeNull())
})

test('a failed action shows its sentence in a polite live region', async () => {
  vi.mocked(api.acceptFriend).mockRejectedValue(new api.ApiError('network'))
  await mount()
  await userEvent.click(button('Accept Bo'))
  const message = await screen.findByText("Can't reach Breakfast Equation. Check your connection and try again.")
  expect(message.closest('[aria-live="polite"]')).not.toBeNull()
})

test('a busy Accept keeps focus and ignores a second press', async () => {
  let finish: (p: api.Person) => void = () => {}
  vi.mocked(api.acceptFriend).mockImplementation(() => new Promise((resolve) => (finish = resolve)))
  await mount()
  const accept = button('Accept Bo')
  await userEvent.click(accept)
  expect(accept.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(accept)
  await userEvent.click(accept)
  expect(api.acceptFriend).toHaveBeenCalledTimes(1)
  finish(BO)
})

const STALE = 'That changed in the meantime. The list is up to date now.'

/** The next list arrives after a real delay, as over a network, not in a microtask. */
const slowReload = (list: api.FriendsList) =>
  vi.mocked(api.getFriends).mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(list), 30)))

test('Accept on a request that went away keeps the message and puts focus on a heading', async () => {
  vi.mocked(api.acceptFriend).mockRejectedValue(new api.ApiError('not_found'))
  await mount()
  slowReload({ ...LIST, requests: [] })
  await userEvent.click(button('Accept Bo'))
  await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'Requests' })).toBeNull())
  const message = screen.getByText(STALE)
  expect(message.closest('[aria-live="polite"]')).not.toBeNull()
  expect(document.activeElement?.tagName).toMatch(/^H[12]$/)
})

test('Cancel on the last invite after it went away keeps the message and puts focus on a heading', async () => {
  vi.mocked(api.cancelInvite).mockRejectedValue(new api.ApiError('not_found'))
  await mount()
  slowReload({ ...LIST, invites: [] })
  await userEvent.click(button('Cancel invite for Cy'))
  await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'Invites' })).toBeNull())
  const message = screen.getByText(STALE)
  expect(message.closest('[aria-live="polite"]')).not.toBeNull()
  expect(document.activeElement?.tagName).toMatch(/^H[12]$/)
})

test('Remove on someone who is no longer a friend closes the dialog, focuses Your friends and keeps the message', async () => {
  vi.mocked(api.removeFriend).mockRejectedValue(new api.ApiError('not_found'))
  await mount()
  await userEvent.click(button('Remove Ari'))
  vi.mocked(api.getFriends).mockResolvedValue({ ...LIST, friends: [] })
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }))
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Remove Ari' })).toBeNull())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Your friends' }))
  expect(screen.getByText(STALE).closest('[aria-live="polite"]')).not.toBeNull()
  expect(api.removeFriend).toHaveBeenCalledTimes(1)
})

test('Decline on a request that went away keeps the message and puts focus on a heading', async () => {
  vi.mocked(api.removeFriend).mockRejectedValue(new api.ApiError('not_found'))
  await mount()
  slowReload({ ...LIST, requests: [] })
  await userEvent.click(button('Decline Bo'))
  await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'Requests' })).toBeNull())
  expect(screen.getByText(STALE).closest('[aria-live="polite"]')).not.toBeNull()
  expect(document.activeElement?.tagName).toMatch(/^H[12]$/)
})

test('iOS Safari: with no clipboard, the read-only link is selected by range even when select() does nothing', async () => {
  const field = await makeLink()
  const select = vi.spyOn(HTMLInputElement.prototype, 'select').mockImplementation(() => {})
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
  field.setSelectionRange(0, 0)
  fireEvent.click(button('Copy link'))
  await screen.findByText('Press Ctrl+C or Cmd+C to copy')
  expect(document.activeElement).toBe(field)
  expect(field.selectionStart).toBe(0)
  expect(field.selectionEnd).toBe(field.value.length)
  select.mockRestore()
})

test('sent requests show as a Sent row with Withdraw, named with the person', async () => {
  await mount({ ...LIST, sent: [DEE] })
  expect(screen.getByRole('heading', { level: 2, name: 'Sent' })).toBeTruthy()
  expect(main().getByText('Dee')).toBeTruthy()
  expect(screen.getByText('Request sent, waiting for Dee')).toBeTruthy()
  expect(button('Withdraw request to Dee')).toBeTruthy()
})

test('with no sent requests there is no Sent section', async () => {
  await mount()
  expect(screen.queryByRole('heading', { name: 'Sent' })).toBeNull()
})

test('Withdraw calls removeFriend and drops the Sent row', async () => {
  vi.mocked(api.removeFriend).mockResolvedValue(undefined)
  await mount({ ...LIST, sent: [DEE] })
  vi.mocked(api.getFriends).mockResolvedValue(LIST)
  await userEvent.click(button('Withdraw request to Dee'))
  expect(api.removeFriend).toHaveBeenCalledWith('s1')
  await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'Sent' })).toBeNull())
  expect(document.activeElement?.tagName).toMatch(/^H[12]$/)
})

test('Withdraw on a request that went away keeps the message and puts focus on a heading', async () => {
  vi.mocked(api.removeFriend).mockRejectedValue(new api.ApiError('not_found'))
  await mount({ ...LIST, sent: [DEE] })
  slowReload(LIST)
  await userEvent.click(button('Withdraw request to Dee'))
  await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'Sent' })).toBeNull())
  expect(screen.getByText(STALE).closest('[aria-live="polite"]')).not.toBeNull()
  expect(document.activeElement?.tagName).toMatch(/^H[12]$/)
})

const RELOAD_FAILED = "That worked, but the list didn't refresh. Can't reach Breakfast Equation. Check your connection and try again."

test('a failed reload after a successful Accept says so, with Try again, and does not read as the Accept failing', async () => {
  vi.mocked(api.acceptFriend).mockResolvedValue(BO)
  await mount()
  vi.mocked(api.getFriends).mockRejectedValue(new api.ApiError('network'))
  await userEvent.click(button('Accept Bo'))
  const message = await screen.findByText(RELOAD_FAILED)
  expect(message.closest('[aria-live="polite"]')).not.toBeNull()
  expect(screen.queryByText("Can't reach Breakfast Equation. Check your connection and try again.")).toBeNull()
  const retry = button('Try again')
  expect(document.activeElement).toBe(retry)
  vi.mocked(api.getFriends).mockResolvedValue({ ...LIST, friends: [ARI, BO], requests: [] })
  await userEvent.click(retry)
  expect(await screen.findByRole('button', { name: 'Remove Bo' })).toBeTruthy()
  expect(screen.queryByText(RELOAD_FAILED)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
})

test('a failed reload after a successful removal says so with Try again', async () => {
  vi.mocked(api.removeFriend).mockResolvedValue(undefined)
  await mount()
  await userEvent.click(button('Remove Ari'))
  vi.mocked(api.getFriends).mockRejectedValue(new api.ApiError('network'))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }))
  expect(await screen.findByText(RELOAD_FAILED)).toBeTruthy()
  expect(button('Try again')).toBeTruthy()
})

describe('opening an invite link while signed in', () => {
  const LINK = '/invite/ABCDEFGHIJKLMNOPQRSTUV'
  const AVA: api.Person = { id: 'o1', name: 'Ava', faceKey: null }

  test.each([
    ['requested', { result: 'requested', to: AVA }, 'Request sent to Ava.'],
    ['already friends', { result: 'already', status: 'accepted', to: AVA }, 'You and Ava are already connected.'],
    ['a pending pair', { result: 'already', status: 'pending', to: AVA }, 'You already have a request with Ava.'],
    ['your own link', { result: 'own' }, "That's your own invite link."],
  ] as const)('%s: uses the link once and lands on Friends with the notice', async (_why, answer, notice) => {
    vi.mocked(api.openInvite).mockResolvedValue(answer as api.InviteUse)
    await mount(LIST, LINK)
    expect(api.openInvite).toHaveBeenCalledTimes(1)
    expect(api.openInvite).toHaveBeenCalledWith('ABCDEFGHIJKLMNOPQRSTUV')
    const message = await screen.findByText(notice)
    expect(message.closest('[aria-live="polite"]')).not.toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Friends' })).toBeTruthy()
  })

  test('a reply that arrives after the person has moved elsewhere does not pull them back', async () => {
    let answer!: (use: api.InviteUse) => void
    vi.mocked(api.openInvite).mockReturnValue(new Promise((resolve) => (answer = resolve)))
    render(<Harness path={LINK} />)
    await userEvent.click(screen.getAllByRole('link', { name: 'Profile' })[0]!)
    const heading = screen.getByRole('heading', { level: 1 }).textContent
    await act(async () => answer({ result: 'own' }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(heading)
    expect(api.getFriends).not.toHaveBeenCalled()
  })

  test('under StrictMode the link is used once and still lands on Friends', async () => {
    vi.mocked(api.openInvite).mockResolvedValue({ result: 'own' })
    vi.mocked(api.getFriends).mockResolvedValue(LIST)
    render(
      <StrictMode>
        <Harness path={LINK} />
      </StrictMode>,
    )
    expect(await screen.findByText("That's your own invite link.")).toBeTruthy()
    expect(api.openInvite).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['an expired', 'invite_expired', 'This invite has expired. Ask your friend for a new link.'],
    ['a used or unknown', 'invite_needed', "That invite link doesn't work anymore. Ask your friend for a new one."],
  ] as const)('%s link lands on Friends with its message', async (_why, code, notice) => {
    vi.mocked(api.openInvite).mockRejectedValue(new api.ApiError(code))
    await mount(LIST, LINK)
    expect((await screen.findByText(notice)).closest('[aria-live="polite"]')).not.toBeNull()
  })
})
