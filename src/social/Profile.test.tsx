// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import * as api from './api.ts'
import { AuthContext } from './auth-context.ts'
import { AppRoutes } from './SocialApp.tsx'

vi.mock('./api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  setName: vi.fn(),
  uploadFace: vi.fn(),
  removeFace: vi.fn(),
}))

// The real step needs a camera and a canvas; this one hands back a face.
const FACE = new Blob(['RIFF'], { type: 'image/webp' })
vi.mock('./face/FaceStep.tsx', () => ({
  default: ({
    onDone,
    skippable,
    doneLabel,
  }: {
    onDone(blob: Blob | null): void
    skippable: boolean
    doneLabel: string
  }) => (
    <div>
      <h1 tabIndex={-1}>Fit your head in the circle</h1>
      <button type="button" onClick={() => onDone(FACE)}>
        {doneLabel}
      </button>
      {skippable && <button type="button">Skip for now</button>}
    </div>
  ),
}))

const PLAIN: api.Me = { id: 'u1', name: 'Maya', faceKey: null, onboarded: true, friendsCount: 0, requestCount: 0 }
const FACED: api.Me = { ...PLAIN, faceKey: 'k1' }

function Harness({ initial }: { initial: api.Me }) {
  const [me, setMe] = useState(initial)
  return (
    <AuthContext
      value={{ status: 'signed_in', me, error: null, retry: vi.fn(), signedIn: vi.fn(), setMe, signOut: vi.fn() }}
    >
      <MemoryRouter initialEntries={['/profile']}>
        <AppRoutes />
      </MemoryRouter>
    </AuthContext>
  )
}

const mount = (me: api.Me = PLAIN) => render(<Harness initial={me} />)

const button = (name: string) => screen.getByRole('button', { name })
const main = () => within(screen.getByRole('main'))
const figureHead = () => screen.getByRole('img', { name: 'Maya waving' }).querySelector('img')
const shellHeads = () => [...document.querySelectorAll('.shell-side img.head')]
const src = (key: string) => api.faceUrl('u1', key)

beforeEach(() => {
  vi.mocked(api.setName).mockReset()
  vi.mocked(api.uploadFace).mockReset()
  vi.mocked(api.removeFace).mockReset()
  URL.createObjectURL = vi.fn(() => 'blob:face')
  URL.revokeObjectURL = vi.fn()
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    // As in a browser, closing a closed dialog fires no close event.
    if (!this.open) return
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
})

test('shows the name, the friends count and the waving figure', () => {
  mount()
  expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeTruthy()
  expect(main().getByText('Maya')).toBeTruthy()
  expect(main().getByText('0 friends')).toBeTruthy()
  expect(screen.getByRole('img', { name: 'Maya waving' })).toBeTruthy()
})

test('one friend is singular', () => {
  mount({ ...PLAIN, friendsCount: 1 })
  expect(main().getByText('1 friend')).toBeTruthy()
})

test('Edit, type, Save calls setName and shows the new name', async () => {
  vi.mocked(api.setName).mockResolvedValue({ ...PLAIN, name: 'Maya B' })
  mount()
  await userEvent.click(button('Edit name'))
  const field = screen.getByLabelText('Your name')
  expect(document.activeElement).toBe(field)
  await userEvent.clear(field)
  await userEvent.type(field, '  Maya B  ')
  await userEvent.click(button('Save'))
  expect(api.setName).toHaveBeenCalledWith('Maya B')
  expect(main().getByText('Maya B')).toBeTruthy()
  expect(screen.queryByLabelText('Your name')).toBeNull()
  expect(document.activeElement).toBe(button('Edit name'))
})

test('Cancel restores the name', async () => {
  mount()
  await userEvent.click(button('Edit name'))
  await userEvent.type(screen.getByLabelText('Your name'), 'zzz')
  await userEvent.click(button('Cancel'))
  expect(main().getByText('Maya')).toBeTruthy()
  expect(api.setName).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(button('Edit name'))
  await userEvent.click(button('Edit name'))
  expect((screen.getByLabelText('Your name') as HTMLInputElement).value).toBe('Maya')
})

test('a 41-character name blocks Save with the message', async () => {
  mount()
  await userEvent.click(button('Edit name'))
  const field = screen.getByLabelText('Your name')
  await userEvent.clear(field)
  await userEvent.type(field, 'a'.repeat(41))
  expect(screen.getByText('Use 1 to 40 characters.')).toBeTruthy()
  expect(field.getAttribute('aria-invalid')).toBe('true')
  expect(button('Save').hasAttribute('disabled')).toBe(true)
  await userEvent.type(field, '{Enter}')
  expect(api.setName).not.toHaveBeenCalled()
})

test('a failed name save shows the error and keeps the field', async () => {
  vi.mocked(api.setName).mockRejectedValue(new api.ApiError('network'))
  mount()
  await userEvent.click(button('Edit name'))
  await userEvent.click(button('Save'))
  expect(await screen.findByText(/Check your connection/)).toBeTruthy()
  expect(screen.getByLabelText('Your name')).toBeTruthy()
  expect(button('Save').hasAttribute('disabled')).toBe(false)
})

test('Retake opens the face step with no skip, and Done uploads and returns', async () => {
  vi.mocked(api.uploadFace).mockResolvedValue(FACED)
  mount()
  await userEvent.click(button('Retake my face'))
  const heading = screen.getByRole('heading', { level: 1, name: 'Fit your head in the circle' })
  expect(document.activeElement).toBe(heading)
  expect(screen.queryByRole('button', { name: 'Skip for now' })).toBeNull()
  await userEvent.click(button('Use this face'))
  expect(api.uploadFace).toHaveBeenCalledWith(FACE)
  expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeTruthy()
  expect(figureHead()?.getAttribute('src')).toBe(src('k1'))
  expect(document.activeElement).toBe(button('Retake my face'))
})

test('Retake can be cancelled', async () => {
  mount()
  await userEvent.click(button('Retake my face'))
  await userEvent.click(button('Cancel'))
  expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeTruthy()
  expect(api.uploadFace).not.toHaveBeenCalled()
})

test('a failed upload shows the error with Try again', async () => {
  vi.mocked(api.uploadFace).mockRejectedValueOnce(new api.ApiError('too_large')).mockResolvedValueOnce(FACED)
  mount()
  await userEvent.click(button('Retake my face'))
  await userEvent.click(button('Use this face'))
  expect(screen.getByText('That photo is too big. Try another one.')).toBeTruthy()
  await userEvent.click(button('Try again'))
  expect(api.uploadFace).toHaveBeenCalledTimes(2)
  expect(vi.mocked(api.uploadFace).mock.calls[1][0]).toBe(FACE)
  expect(figureHead()?.getAttribute('src')).toBe(src('k1'))
})

test('the blueberry button is hidden without a face', () => {
  mount()
  expect(screen.queryByRole('button', { name: 'Use the blueberry head' })).toBeNull()
})

test('Cancel in the dialog keeps the face and returns focus to the trigger', async () => {
  mount(FACED)
  await userEvent.click(button('Use the blueberry head'))
  expect(screen.getByRole('dialog', { name: 'Use the blueberry head?' })).toBeTruthy()
  await userEvent.click(button('Cancel'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.removeFace).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(button('Use the blueberry head'))
})

test('Confirm calls removeFace and shows the blueberry everywhere', async () => {
  vi.mocked(api.removeFace).mockResolvedValue(PLAIN)
  mount(FACED)
  await userEvent.click(button('Use the blueberry head'))
  await userEvent.click(button('Confirm'))
  expect(api.removeFace).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(figureHead()).toBeNull()
  expect(shellHeads()).toHaveLength(0)
  expect(screen.queryByRole('button', { name: 'Use the blueberry head' })).toBeNull()
  expect(document.activeElement).toBe(button('Retake my face'))
})

test('a failed removal shows the error in the dialog', async () => {
  vi.mocked(api.removeFace).mockRejectedValue(new api.ApiError('server'))
  mount(FACED)
  await userEvent.click(button('Use the blueberry head'))
  await userEvent.click(button('Confirm'))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText('Something went wrong on our side. Try again.')).toBeTruthy()
  expect(figureHead()).not.toBeNull()
})

test('the sidebar and the Profile tab show the head, decorative', () => {
  mount(FACED)
  const heads = shellHeads()
  expect(heads.map((img) => [img.getAttribute('src'), img.getAttribute('alt')])).toEqual([
    [src('k1'), ''],
    [src('k1'), ''],
  ])
  expect(screen.getByRole('link', { name: 'Profile' })).toBeTruthy()
})

test('a head that failed to load is replaced by the new face after Retake', async () => {
  vi.mocked(api.uploadFace).mockResolvedValue({ ...PLAIN, faceKey: 'k2' })
  mount(FACED)
  shellHeads().forEach((img) => fireEvent.error(img))
  fireEvent.error(figureHead()!)
  expect(shellHeads()).toHaveLength(0)
  expect(figureHead()).toBeNull()
  await userEvent.click(button('Retake my face'))
  await userEvent.click(button('Use this face'))
  expect(figureHead()?.getAttribute('src')).toBe(src('k2'))
  expect(shellHeads().map((img) => img.getAttribute('src'))).toEqual([src('k2'), src('k2')])
})

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  let reject: (reason: unknown) => void = () => {}
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

test('Escape twice while removing: a failure reopens the dialog with the error', async () => {
  const removal = deferred<api.Me>()
  vi.mocked(api.removeFace).mockReturnValue(removal.promise)
  mount(FACED)
  await userEvent.click(button('Use the blueberry head'))
  await userEvent.click(button('Confirm'))
  // A browser closes the dialog on a repeat Escape even though cancel was prevented.
  const dialog = document.querySelector('dialog')!
  dialog.close()
  expect(dialog.open).toBe(false)
  removal.reject(new api.ApiError('server'))
  await vi.waitFor(() => expect(dialog.open).toBe(true))
  expect(within(screen.getByRole('dialog')).getByText('Something went wrong on our side. Try again.')).toBeTruthy()
  expect(figureHead()).not.toBeNull()
})

test('Escape twice while removing: success still moves focus to Retake my face', async () => {
  const removal = deferred<api.Me>()
  vi.mocked(api.removeFace).mockReturnValue(removal.promise)
  mount(FACED)
  await userEvent.click(button('Use the blueberry head'))
  await userEvent.click(button('Confirm'))
  document.querySelector('dialog')!.close()
  removal.resolve(PLAIN)
  await vi.waitFor(() => expect(figureHead()).toBeNull())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(button('Retake my face'))
})

test('busy Confirm keeps focus, and a second Confirm or a Cancel does nothing', async () => {
  vi.mocked(api.removeFace).mockReturnValue(new Promise(() => {}))
  mount(FACED)
  await userEvent.click(button('Use the blueberry head'))
  const confirm = button('Confirm')
  await userEvent.click(confirm)
  expect(confirm.getAttribute('aria-disabled')).toBe('true')
  expect(confirm.hasAttribute('disabled')).toBe(false)
  expect(document.activeElement).toBe(confirm)
  await userEvent.click(confirm)
  expect(api.removeFace).toHaveBeenCalledTimes(1)
  const cancel = within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' })
  expect(cancel.getAttribute('aria-disabled')).toBe('true')
  await userEvent.click(cancel)
  expect(screen.getByRole('dialog')).toBeTruthy()
})

test('busy Save keeps focus, and a second Save or a Cancel does nothing', async () => {
  vi.mocked(api.setName).mockReturnValue(new Promise(() => {}))
  mount()
  await userEvent.click(button('Edit name'))
  const save = button('Save')
  await userEvent.click(save)
  expect(save.getAttribute('aria-disabled')).toBe('true')
  expect(save.hasAttribute('disabled')).toBe(false)
  expect(document.activeElement).toBe(save)
  await userEvent.click(save)
  expect(api.setName).toHaveBeenCalledTimes(1)
  const cancel = button('Cancel')
  expect(cancel.getAttribute('aria-disabled')).toBe('true')
  await userEvent.click(cancel)
  expect(screen.getByLabelText('Your name')).toBeTruthy()
})

test('busy Try again in Retake keeps focus and ignores a second press', async () => {
  vi.mocked(api.uploadFace).mockRejectedValueOnce(new api.ApiError('network')).mockReturnValueOnce(new Promise(() => {}))
  mount()
  await userEvent.click(button('Retake my face'))
  await userEvent.click(button('Use this face'))
  const again = await screen.findByRole('button', { name: 'Try again' })
  await userEvent.click(again)
  expect(again.isConnected).toBe(true)
  expect(again.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(again)
  await userEvent.click(again)
  expect(api.uploadFace).toHaveBeenCalledTimes(2)
})

test('Retake from the upload error goes back to the face step and frees the old preview', async () => {
  vi.mocked(api.uploadFace).mockRejectedValue(new api.ApiError('network'))
  URL.createObjectURL = vi.fn().mockReturnValueOnce('blob:one').mockReturnValueOnce('blob:two')
  mount()
  await userEvent.click(button('Retake my face'))
  await userEvent.click(button('Use this face'))
  await screen.findByRole('button', { name: 'Try again' })
  await userEvent.click(button('Retake'))
  expect(screen.getByRole('heading', { level: 1, name: 'Fit your head in the circle' })).toBeTruthy()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:one')
  // A second face replaces the first; leaving frees it too.
  await userEvent.click(button('Use this face'))
  await screen.findByRole('button', { name: 'Try again' })
  expect(URL.revokeObjectURL).not.toHaveBeenCalledWith('blob:two')
  await userEvent.click(button('Cancel'))
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:two')
})

test('a saved retake frees its preview URL when the Profile comes back', async () => {
  vi.mocked(api.uploadFace).mockResolvedValue(FACED)
  mount()
  await userEvent.click(button('Retake my face'))
  await userEvent.click(button('Use this face'))
  expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeTruthy()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:face')
})
