// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { hasInvite } from './invite.ts'
import * as api from './api.ts'
import { AuthProvider } from './auth.tsx'
import { AppRoutes } from './SocialApp.tsx'

vi.mock('./api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  getMe: vi.fn(),
  uploadFace: vi.fn(),
  removeFace: vi.fn(),
  finishOnboarding: vi.fn(),
  openInvite: vi.fn(),
  getFriends: vi.fn(),
  devSignIn: vi.fn(),
}))

// The real step needs a camera and a canvas; this one hands back a face or skips.
const FACE = new Blob(['RIFF'], { type: 'image/webp' })
vi.mock('./face/FaceStep.tsx', () => ({
  default: ({ onDone, doneLabel }: { onDone(blob: Blob | null): void; doneLabel: string }) => (
    <div>
      <h1>Fit your head in the circle</h1>
      <button type="button" onClick={() => onDone(FACE)}>
        {doneLabel}
      </button>
      <button type="button" onClick={() => onDone(null)}>
        Skip for now
      </button>
    </div>
  ),
}))

const NEW = { id: 'u1', name: 'Maya', faceKey: null, onboarded: false, friendsCount: 0, requestCount: 0 }
const DONE = { ...NEW, onboarded: true }

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>
}

async function mount(path: string, me: api.Me | null) {
  vi.mocked(api.getMe).mockResolvedValue(me)
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <Where />
      </MemoryRouter>
    </AuthProvider>,
  )
  await screen.findByTestId('where')
  // Every screen after loading has a top heading.
  await screen.findByRole('heading', { level: 1 })
}

const where = () => screen.getByTestId('where').textContent

beforeEach(() => {
  vi.mocked(api.uploadFace).mockReset()
  vi.mocked(api.finishOnboarding).mockReset()
  vi.mocked(api.removeFace).mockReset()
  vi.mocked(api.openInvite).mockReset()
  URL.createObjectURL = vi.fn(() => 'blob:face')
  URL.revokeObjectURL = vi.fn()
})

test('a user who is not onboarded, opening /inbox, lands on the face step at /setup', async () => {
  await mount('/inbox', NEW)
  expect(screen.getByRole('heading', { level: 1, name: 'Fit your head in the circle' })).toBeTruthy()
  expect(where()).toBe('/setup')
  expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull()
})

test('skip, then a 41-character name shows the limit and keeps Continue disabled', async () => {
  await mount('/', NEW)
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  const field = screen.getByLabelText('What should friends call you?')
  expect((field as HTMLInputElement).value).toBe('Maya')
  await userEvent.clear(field)
  await userEvent.type(field, 'a'.repeat(41))
  const message = screen.getByText('Use 1 to 40 characters.')
  expect(message.closest('[aria-live="polite"]')).not.toBeNull()
  expect(field.getAttribute('aria-invalid')).toBe('true')
  expect(screen.getByRole('button', { name: 'Continue' }).hasAttribute('disabled')).toBe(true)
  await userEvent.clear(field)
  await userEvent.type(field, '   ')
  expect(screen.getByRole('button', { name: 'Continue' }).hasAttribute('disabled')).toBe(true)
})

test('the prefilled name is cut to 40 characters', async () => {
  await mount('/', { ...NEW, name: 'b'.repeat(50) })
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  expect((screen.getByLabelText('What should friends call you?') as HTMLInputElement).value).toBe('b'.repeat(40))
})

test('a prefilled name cut at 40 does not end in half an emoji', async () => {
  await mount('/', { ...NEW, name: `${'b'.repeat(39)}\u{1F600}c` })
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  expect((screen.getByLabelText('What should friends call you?') as HTMLInputElement).value).toBe('b'.repeat(39))
})

test('skipping after a face was saved earlier removes it, for the blueberry head', async () => {
  vi.mocked(api.removeFace).mockResolvedValue(NEW)
  await mount('/', { ...NEW, faceKey: 'k1' })
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  expect(api.removeFace).toHaveBeenCalledTimes(1)
  await vi.waitFor(() => expect(screen.getByRole('img', { name: 'You, waving' }).querySelector('img')).toBeNull())
  expect(screen.getByLabelText('What should friends call you?')).toBeTruthy()
})

test('skipping with no face saved does not call removeFace', async () => {
  await mount('/', NEW)
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  expect(api.removeFace).not.toHaveBeenCalled()
})

test('a busy Continue keeps focus and ignores a second press', async () => {
  vi.mocked(api.finishOnboarding).mockReturnValue(new Promise(() => {}))
  await mount('/', NEW)
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  const next = screen.getByRole('button', { name: 'Continue' })
  await userEvent.click(next)
  expect(next.getAttribute('aria-disabled')).toBe('true')
  expect(next.hasAttribute('disabled')).toBe(false)
  expect(document.activeElement).toBe(next)
  await userEvent.click(next)
  await userEvent.keyboard('{Enter}')
  expect(api.finishOnboarding).toHaveBeenCalledTimes(1)
})

test('a busy Try again keeps focus and ignores a second press', async () => {
  vi.mocked(api.uploadFace).mockRejectedValueOnce(new api.ApiError('network')).mockReturnValueOnce(new Promise(() => {}))
  await mount('/', NEW)
  await userEvent.click(screen.getByRole('button', { name: 'Looks good' }))
  const again = await screen.findByRole('button', { name: 'Try again' })
  await userEvent.click(again)
  expect(again.isConnected).toBe(true)
  expect(again.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(again)
  await userEvent.click(again)
  expect(api.uploadFace).toHaveBeenCalledTimes(2)
})

test('a valid name finishes onboarding and shows the Feed', async () => {
  vi.mocked(api.finishOnboarding).mockResolvedValue({ ...DONE, name: 'Maya B' })
  await mount('/', NEW)
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  const field = screen.getByLabelText('What should friends call you?')
  await userEvent.clear(field)
  await userEvent.type(field, '  Maya B  {Enter}')
  expect(api.finishOnboarding).toHaveBeenCalledWith('Maya B')
  expect(await screen.findByRole('heading', { level: 1, name: 'Feed' })).toBeTruthy()
  expect(where()).toBe('/')
  expect(api.uploadFace).not.toHaveBeenCalled()
})

test('a name the server refuses shows its sentence and stays on the step', async () => {
  vi.mocked(api.finishOnboarding).mockRejectedValue(new api.ApiError('bad_name'))
  await mount('/', NEW)
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(await screen.findByText('Use 1 to 40 characters.')).toBeTruthy()
  expect(where()).toBe('/setup')
})

test('an onboarded user opening /setup lands on the Feed at /', async () => {
  await mount('/setup', DONE)
  expect(screen.getByRole('heading', { level: 1, name: 'Feed' })).toBeTruthy()
  expect(where()).toBe('/')
})

test('Looks good uploads the face before the name step', async () => {
  vi.mocked(api.uploadFace).mockResolvedValue({ ...NEW, faceKey: 'k1' })
  await mount('/', NEW)
  await userEvent.click(screen.getByRole('button', { name: 'Looks good' }))
  expect(api.uploadFace).toHaveBeenCalledWith(FACE)
  expect(await screen.findByLabelText('What should friends call you?')).toBeTruthy()
})

test('a failed upload shows the error with Try again, keeping the snapped face', async () => {
  vi.mocked(api.uploadFace)
    .mockRejectedValueOnce(new api.ApiError('too_large'))
    .mockResolvedValueOnce({ ...NEW, faceKey: 'k1' })
  await mount('/', NEW)
  await userEvent.click(screen.getByRole('button', { name: 'Looks good' }))
  expect(await screen.findByText('That photo is too big. Try another one.')).toBeTruthy()
  expect(screen.getByRole('img', { name: 'You, waving' }).querySelector('img')?.getAttribute('src')).toBe('blob:face')
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(api.uploadFace).toHaveBeenCalledTimes(2)
  expect(vi.mocked(api.uploadFace).mock.calls[1][0]).toBe(FACE)
  expect(await screen.findByLabelText('What should friends call you?')).toBeTruthy()
})

test('after a failed upload, Retake goes back to the face step', async () => {
  vi.mocked(api.uploadFace).mockRejectedValue(new api.ApiError('network'))
  await mount('/', NEW)
  await userEvent.click(screen.getByRole('button', { name: 'Looks good' }))
  await screen.findByRole('button', { name: 'Try again' })
  await userEvent.click(screen.getByRole('button', { name: 'Retake' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Fit your head in the circle' })).toBeTruthy()
})

test('Retake after a failed upload, then Skip, leaves no stale error on the name step', async () => {
  vi.mocked(api.uploadFace).mockRejectedValue(new api.ApiError('too_large'))
  await mount('/', NEW)
  await userEvent.click(screen.getByRole('button', { name: 'Looks good' }))
  await screen.findByText('That photo is too big. Try another one.')
  await userEvent.click(screen.getByRole('button', { name: 'Retake' }))
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  expect(await screen.findByLabelText('What should friends call you?')).toBeTruthy()
  expect(screen.queryByText('That photo is too big. Try another one.')).toBeNull()
})

afterEach(() => sessionStorage.clear())

test('an invite link opened before onboarding is kept, then used once onboarding is done', async () => {
  const CODE = 'ABCDEFGHIJKLMNOPQRSTUV'
  vi.mocked(api.finishOnboarding).mockResolvedValue(DONE)
  vi.mocked(api.openInvite).mockResolvedValue({ result: 'requested', to: { id: 'o1', name: 'Ava', faceKey: null } })
  vi.mocked(api.getFriends).mockResolvedValue({ friends: [], requests: [], sent: [{ id: 'o1', name: 'Ava', faceKey: null }], invites: [] })
  await mount(`/invite/${CODE}`, NEW)
  expect(where()).toBe('/setup')
  expect(hasInvite()).toBe(true)
  expect(api.openInvite).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(await screen.findByText('Request sent to Ava.')).toBeTruthy()
  expect(where()).toBe('/friends')
  expect(api.openInvite).toHaveBeenCalledTimes(1)
  expect(api.openInvite).toHaveBeenCalledWith(CODE)
  expect(hasInvite()).toBe(false)
})

/** Signs in on the welcome screen's dev form, which sends the kept invite code with the sign-in. */
async function devSignInAs(me: api.Me) {
  vi.mocked(api.devSignIn).mockResolvedValue(me)
  await userEvent.type(screen.getByLabelText('Email'), 'b@example.com')
  await userEvent.type(screen.getByLabelText('Name'), 'Bea')
  await userEvent.click(screen.getByRole('button', { name: 'Dev sign-in' }))
}

test('a new account that signed up through an invite link does not use the spent code again after setup', async () => {
  const CODE = 'NEWACCOUNTxxxxxxxxxxxx'
  vi.mocked(api.finishOnboarding).mockResolvedValue(DONE)
  await mount(`/invite/${CODE}`, null)
  await devSignInAs(NEW)
  expect(api.devSignIn).toHaveBeenCalledWith('b@example.com', 'Bea', CODE)
  await screen.findByRole('button', { name: 'Skip for now' })
  expect(where()).toBe('/setup')
  expect(hasInvite()).toBe(false)
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Feed' })).toBeTruthy()
  expect(where()).toBe('/')
  expect(api.openInvite).not.toHaveBeenCalled()
})

test('an existing account that signs in on an invite link does not use the code a second time', async () => {
  const CODE = 'EXISTINGxxxxxxxxxxxxxx'
  await mount(`/invite/${CODE}`, null)
  await devSignInAs(DONE)
  expect(api.devSignIn).toHaveBeenCalledWith('b@example.com', 'Bea', CODE)
  expect(await screen.findByRole('heading', { level: 1, name: 'Feed' })).toBeTruthy()
  expect(where()).toBe('/')
  expect(api.openInvite).not.toHaveBeenCalled()
})
