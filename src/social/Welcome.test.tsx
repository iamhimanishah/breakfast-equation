// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { ApiError, devSignIn, signInWithGoogle } from './api.ts'
import { AuthContext, type Auth } from './auth-context.ts'
import { rememberInvite, takeInvite } from './invite.ts'
import Welcome from './Welcome.tsx'

vi.mock('./google-button.tsx', () => ({
  default: ({ onCredential }: { onCredential(credential: string): void }) => (
    <button type="button" onClick={() => onCredential('cred')}>
      fake credential
    </button>
  ),
}))

vi.mock('./api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api.ts')>()),
  signInWithGoogle: vi.fn(),
  devSignIn: vi.fn(),
}))

const USER = { id: 'u1', name: 'Maya', faceKey: null, onboarded: true, friendsCount: 0, requestCount: 0 }

function mount(props: { invited?: boolean } = {}) {
  const auth: Auth = {
    status: 'signed_out',
    me: null,
    error: null,
    retry: vi.fn(),
    signedIn: vi.fn(),
    setMe: vi.fn(),
    signOut: vi.fn(),
  }
  render(
    <AuthContext value={auth}>
      <Welcome {...props} />
    </AuthContext>,
  )
  return auth
}

afterEach(() => {
  vi.mocked(signInWithGoogle).mockReset()
  vi.mocked(devSignIn).mockReset()
  vi.unstubAllEnvs()
  sessionStorage.clear()
})

test('shows the mascot screen copy and sets the title', () => {
  mount()
  expect(screen.getByRole('heading', { level: 1, name: 'Breakfast Equation' })).toBeTruthy()
  expect(screen.getByText('Send a recipe. They get one watch.')).toBeTruthy()
  expect(screen.queryByText("You've been invited. Sign in with Google to join.")).toBeNull()
  expect(document.title).toBe('Breakfast Equation')
})

test('a credential with a remembered invite sends it once and signs in', async () => {
  rememberInvite('abc')
  vi.mocked(signInWithGoogle).mockResolvedValue(USER)
  const auth = mount()
  await userEvent.click(screen.getByRole('button', { name: 'fake credential' }))
  expect(signInWithGoogle).toHaveBeenCalledTimes(1)
  expect(signInWithGoogle).toHaveBeenCalledWith('cred', 'abc')
  await vi.waitFor(() => expect(auth.signedIn).toHaveBeenCalledWith(USER))
  expect(takeInvite()).toBeUndefined()
})

test('invite_needed shows the sentence in a polite live region', async () => {
  vi.mocked(signInWithGoogle).mockRejectedValue(new ApiError('invite_needed'))
  const auth = mount()
  await userEvent.click(screen.getByRole('button', { name: 'fake credential' }))
  const message = await screen.findByText('You need an invite from a friend to join.')
  expect(message.closest('[aria-live="polite"]')).not.toBeNull()
  expect(auth.signedIn).not.toHaveBeenCalled()
  expect(takeInvite()).toBeUndefined()
})

test('an expired invite shows its own sentence', async () => {
  rememberInvite('abc')
  vi.mocked(signInWithGoogle).mockRejectedValue(new ApiError('invite_expired'))
  const auth = mount()
  await userEvent.click(screen.getByRole('button', { name: 'fake credential' }))
  const message = await screen.findByText('This invite has expired. Ask your friend for a new link.')
  expect(message.closest('[aria-live="polite"]')).not.toBeNull()
  expect(auth.signedIn).not.toHaveBeenCalled()
})

test('a failed sign-in puts the sent invite back for a retry', async () => {
  rememberInvite('abc')
  vi.mocked(signInWithGoogle).mockRejectedValue(new ApiError('bad_token'))
  mount()
  await userEvent.click(screen.getByRole('button', { name: 'fake credential' }))
  expect(await screen.findByText("That sign-in didn't work. Try again.")).toBeTruthy()
  expect(takeInvite()).toBe('abc')
})

test('the live region is rendered and empty before any error', () => {
  mount()
  const region = document.querySelector('[aria-live="polite"]')
  expect(region).not.toBeNull()
  expect(region?.textContent).toBe('')
})

test('a remembered invite shows the invited line', () => {
  rememberInvite('abc')
  mount()
  expect(screen.getByText("You've been invited. Sign in with Google to join.")).toBeTruthy()
})

test('the invited prop shows the invited line', () => {
  mount({ invited: true })
  expect(screen.getByText("You've been invited. Sign in with Google to join.")).toBeTruthy()
})

test('in dev mode the dev form calls devSignIn with the invite and signs in', async () => {
  vi.stubEnv('DEV', true)
  rememberInvite('abc')
  vi.mocked(devSignIn).mockResolvedValue(USER)
  const auth = mount()
  await userEvent.type(screen.getByLabelText('Email'), 'maya@example.com')
  await userEvent.type(screen.getByLabelText('Name'), 'Maya')
  await userEvent.click(screen.getByRole('button', { name: 'Dev sign-in' }))
  expect(devSignIn).toHaveBeenCalledTimes(1)
  expect(devSignIn).toHaveBeenCalledWith('maya@example.com', 'Maya', 'abc')
  await vi.waitFor(() => expect(auth.signedIn).toHaveBeenCalledWith(USER))
})

test('outside dev mode there is no dev form', () => {
  vi.stubEnv('DEV', false)
  mount()
  expect(screen.queryByRole('button', { name: 'Dev sign-in' })).toBeNull()
  expect(screen.queryByLabelText('Email')).toBeNull()
})

test('while sign-in is in flight, the buttons are disabled and "Signing you in" is announced politely', async () => {
  vi.stubEnv('DEV', true)
  let finish: (me: typeof USER) => void = () => {}
  vi.mocked(signInWithGoogle).mockImplementation(() => new Promise((resolve) => (finish = resolve)))
  const auth = mount()
  const google = screen.getByRole('button', { name: 'fake credential' })
  await userEvent.click(google)
  const status = screen.getByText('Signing you in')
  expect(status.closest('[aria-live="polite"]')).not.toBeNull()
  expect(google.closest('[inert]')).not.toBeNull()
  expect(screen.getByRole('button', { name: 'Dev sign-in' }).hasAttribute('disabled')).toBe(true)
  google.click()
  expect(signInWithGoogle).toHaveBeenCalledTimes(1)
  finish(USER)
  await vi.waitFor(() => expect(auth.signedIn).toHaveBeenCalledWith(USER))
})

test('after a failed sign-in the Google button works again and the pending note is gone', async () => {
  vi.mocked(signInWithGoogle).mockRejectedValue(new ApiError('bad_token'))
  mount()
  await userEvent.click(screen.getByRole('button', { name: 'fake credential' }))
  await screen.findByText("That sign-in didn't work. Try again.")
  expect(screen.queryByText('Signing you in')).toBeNull()
  expect(screen.getByRole('button', { name: 'fake credential' }).closest('[inert]')).toBeNull()
})
