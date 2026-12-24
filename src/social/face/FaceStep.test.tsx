// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import FaceStep from './FaceStep.tsx'
import UploadCrop from './UploadCrop.tsx'

const BLOCKED = 'Camera access was blocked.'
const MISSING = 'No camera was found.'

function fakeStream() {
  const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }]
  return { stream: { getTracks: () => tracks } as unknown as MediaStream, tracks }
}

function setMediaDevices(value: unknown) {
  Object.defineProperty(navigator, 'mediaDevices', { value, configurable: true })
}

function mount(props: { skippable?: boolean } = {}) {
  const onDone = vi.fn()
  const view = render(<FaceStep onDone={onDone} skippable={props.skippable ?? true} doneLabel="Looks good" />)
  return { onDone, ...view }
}

beforeEach(() => {
  // jsdom has no canvas or object URLs; these keep its "not implemented" noise out of the output.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  URL.createObjectURL = vi.fn(() => 'blob:fake')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  setMediaDevices(undefined)
  vi.restoreAllMocks()
})

describe('camera fallback', () => {
  test('a blocked camera shows the message, the upload button and the skip link', async () => {
    setMediaDevices({ getUserMedia: vi.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError')) })
    mount()
    expect(await screen.findByText(BLOCKED)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Upload a photo instead' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Snap' })).toBeNull()
  })

  test.each(['NotFoundError', 'OverconstrainedError', 'NotReadableError'])('%s says no camera was found', async (name) => {
    setMediaDevices({ getUserMedia: vi.fn().mockRejectedValue(new DOMException('no', name)) })
    mount()
    expect(await screen.findByText(MISSING)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Upload a photo instead' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeTruthy()
  })

  test('no mediaDevices at all shows the same fallback', () => {
    setMediaDevices(undefined)
    mount()
    expect(screen.getByText(MISSING)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Upload a photo instead' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeTruthy()
  })
})

describe('camera', () => {
  test('asks for the front camera without audio', () => {
    const getUserMedia = vi.fn(() => new Promise<MediaStream>(() => {}))
    setMediaDevices({ getUserMedia })
    mount()
    expect(getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
      audio: false,
    })
  })

  test('the oval is named "Camera preview" and Snap is a real button, enabled once live', async () => {
    const { stream } = fakeStream()
    setMediaDevices({ getUserMedia: vi.fn().mockResolvedValue(stream) })
    mount()
    expect(screen.getByRole('img', { name: 'Camera preview' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: 'Fit your head in the circle' })).toBeTruthy()
    const snap = screen.getByRole('button', { name: 'Snap' })
    expect(snap.tagName).toBe('BUTTON')
    await vi.waitFor(() => expect(snap.hasAttribute('disabled')).toBe(false))
  })

  test('leaving the step stops every track of the stream', async () => {
    const { stream, tracks } = fakeStream()
    setMediaDevices({ getUserMedia: vi.fn().mockResolvedValue(stream) })
    const { unmount } = mount()
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Snap' }).hasAttribute('disabled')).toBe(false))
    unmount()
    for (const t of tracks) expect(t.stop).toHaveBeenCalled()
  })

  test('a stream that arrives after leaving is stopped at once', async () => {
    const { stream, tracks } = fakeStream()
    let resolve: (s: MediaStream) => void = () => {}
    setMediaDevices({ getUserMedia: vi.fn(() => new Promise<MediaStream>((r) => (resolve = r))) })
    const { unmount } = mount()
    unmount()
    resolve(stream)
    await vi.waitFor(() => {
      for (const t of tracks) expect(t.stop).toHaveBeenCalled()
    })
  })

  test('choosing a photo stops the camera', async () => {
    const { stream, tracks } = fakeStream()
    setMediaDevices({ getUserMedia: vi.fn().mockResolvedValue(stream) })
    const { container } = mount()
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Snap' }).hasAttribute('disabled')).toBe(false))
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(input?.accept).toBe('image/*')
    await userEvent.upload(input as HTMLInputElement, new File(['x'], 'me.jpg', { type: 'image/jpeg' }))
    for (const t of tracks) expect(t.stop).toHaveBeenCalled()
  })
})

describe('skip', () => {
  test('"Skip for now" gives the blueberry head', async () => {
    setMediaDevices(undefined)
    const { onDone } = mount()
    await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
    expect(onDone).toHaveBeenCalledWith(null)
  })

  test('is hidden when the step is not skippable', () => {
    setMediaDevices(undefined)
    mount({ skippable: false })
    expect(screen.queryByRole('button', { name: 'Skip for now' })).toBeNull()
  })
})

describe('UploadCrop', () => {
  function mountCrop() {
    const onDone = vi.fn()
    render(
      <UploadCrop
        image={document.createElement('canvas')}
        width={1000}
        height={600}
        initial={{ cx: 500, cy: 300, side: 200 }}
        onDone={onDone}
        onCancel={vi.fn()}
      />,
    )
    return onDone
  }

  test('shows the hint, and arrow keys move the photo without dragging', async () => {
    const onDone = mountCrop()
    expect(screen.getByText('Drag to move, use the slider to zoom')).toBeTruthy()
    const area = screen.getByRole('group', { name: 'Photo position' })
    area.focus()
    await userEvent.keyboard('{ArrowRight}{ArrowDown}')
    await userEvent.click(screen.getByRole('button', { name: 'Use this photo' }))
    // The photo moves right and down by 5% of the crop, so the crop moves left and up.
    expect(onDone).toHaveBeenCalledWith({ cx: 490, cy: 290, side: 200 })
  })

  test('the zoom slider has a label and changes the crop size', async () => {
    const onDone = mountCrop()
    const zoom = screen.getByLabelText('Zoom')
    fireEvent.change(zoom, { target: { value: '2' } })
    await userEvent.click(screen.getByRole('button', { name: 'Use this photo' }))
    expect(onDone).toHaveBeenCalledWith({ cx: 500, cy: 300, side: 300 })
  })
})
