// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useState } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { faceUrl } from '../api.ts'
import StoryViewer, { type StoryStep } from './StoryViewer.tsx'

const ARI = { id: 'f1', name: 'Ari', faceKey: 'k9' }
const STEPS: StoryStep[] = [
  { text: 'Whisk the eggs', action: 'whisk' },
  { text: 'Fry them', action: 'fry', media: { url: 'blob:photo', type: 'image' } },
  { text: 'Serve', action: 'serve', media: { url: 'blob:clip', type: 'video' } },
]

const onClose = vi.fn()

type Over = { steps?: StoryStep[]; preview?: boolean }

/** The viewer behind a button, as its caller has it: closing takes it off the page. */
function Opener({ steps = STEPS, preview }: Over) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <StoryViewer
          title="Eggs"
          from={ARI}
          steps={steps}
          preview={preview}
          onClose={(finished) => {
            onClose(finished)
            setOpen(false)
          }}
        />
      )}
    </>
  )
}

async function open(over: Over = {}) {
  const view = render(
    <StrictMode>
      <Opener {...over} />
    </StrictMode>,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Open' }))
  return view
}

const button = (name: string) => screen.getByRole('button', { name })
const dialog = () => screen.getByRole('dialog', { name: 'Eggs' }) as HTMLDialogElement
const gone = () => screen.queryByRole('dialog') === null
const shows = (n: number) => screen.getByRole('heading', { level: 2 }).textContent === STEPS[n - 1].text
const key = (name: string, on: Element = document.activeElement!, more = {}) => fireEvent.keyDown(on, { key: name, ...more })
const video = () => document.querySelector('video')

beforeEach(() => {
  onClose.mockReset()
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
  vi.unstubAllGlobals()
})

test('opens as a modal on step 1, with the sender, the title and the action', async () => {
  await open()
  expect(dialog().open).toBe(true)
  expect(screen.getByText('Step 1 of 3')).toBeTruthy()
  expect(shows(1)).toBe(true)
  expect(screen.getByText('Ari')).toBeTruthy()
  expect(screen.getByRole('img', { name: 'Ari, whisk' }).querySelector('img')?.getAttribute('src')).toBe(faceUrl('f1', 'k9'))
  expect(screen.queryByText("Preview. Doesn't use their watch.")).toBeNull()
  expect(document.activeElement).toBe(button('Next step'))
  expect(onClose).not.toHaveBeenCalled()
})

test('a preview says that it uses no watch', async () => {
  await open({ preview: true })
  expect(screen.getByText("Preview. Doesn't use their watch.")).toBeTruthy()
})

test('the arrow keys go on and back, and stop at step 1', async () => {
  await open()
  key('ArrowLeft')
  expect(shows(1)).toBe(true)
  key('ArrowRight')
  expect(shows(2)).toBe(true)
  expect(screen.getByRole('img', { name: 'Ari, fry' })).toBeTruthy()
  key('ArrowLeft')
  expect(shows(1)).toBe(true)
})

test('the left arrow key goes back one step, not to the start', async () => {
  await open()
  key('ArrowRight')
  key('ArrowRight')
  expect(shows(3)).toBe(true)
  key('ArrowLeft')
  expect(shows(2)).toBe(true)
})

test('arrow keys with a modifier are left to the browser', async () => {
  await open()
  key('ArrowRight', undefined, { altKey: true })
  key('ArrowRight', undefined, { metaKey: true })
  expect(shows(1)).toBe(true)
})

test('the arrow keys are left to a focused video', async () => {
  await open()
  key('ArrowRight')
  key('ArrowRight')
  key('ArrowLeft', video()!)
  expect(shows(3)).toBe(true)
})

test('the two buttons go on and back, and Previous step says when there is nothing before', async () => {
  await open()
  expect(button('Previous step').getAttribute('aria-disabled')).toBe('true')
  await userEvent.click(button('Next step'))
  expect(shows(2)).toBe(true)
  expect(button('Previous step').getAttribute('aria-disabled')).toBeNull()
  await userEvent.click(button('Previous step'))
  expect(shows(1)).toBe(true)
})

test('a tap on the content goes back in the left 35% of the screen and on anywhere else', async () => {
  await open()
  const at = (share: number, on: Element) => fireEvent.click(on, { clientX: window.innerWidth * share })
  at(0.36, screen.getByRole('heading', { level: 2 }))
  expect(shows(2)).toBe(true)
  at(0.34, screen.getByRole('img', { name: 'Ari, fry' }))
  expect(shows(1)).toBe(true)
})

test('a tap on the video is for its controls', async () => {
  await open()
  key('ArrowRight')
  key('ArrowRight')
  fireEvent.click(video()!, { clientX: 0 })
  expect(shows(3)).toBe(true)
})

test('each new step is announced, and focus stays where it is', async () => {
  await open()
  const live = document.querySelector('[aria-live="polite"][aria-atomic="true"]')!
  button('Close recipe').focus()
  key('ArrowRight')
  expect(live.textContent).toBe('Step 2 of 3Fry them')
  expect(document.activeElement).toBe(button('Close recipe'))
})

test('focus goes to Next step when what had it leaves with its step', async () => {
  await open()
  key('ArrowRight')
  key('ArrowRight')
  button('Finish recipe').focus()
  key('ArrowLeft')
  expect(document.activeElement).toBe(button('Next step'))
})

test('a new step starts at its top', async () => {
  await open()
  const scroll = screen.getByRole('group', { name: 'Step 1 of 3' })
  scroll.scrollTop = 120
  key('ArrowRight')
  expect(scroll.scrollTop).toBe(0)
})

describe('closing', () => {
  const last = () => {
    key('ArrowRight')
    key('ArrowRight')
  }

  test.each([
    [false, 'Finish recipe'],
    [true, 'Close preview'],
  ])('the last step has a button that finishes (preview: %s)', async (preview, name) => {
    await open({ preview })
    expect(screen.queryByRole('button', { name })).toBeNull()
    last()
    await userEvent.click(button(name))
    expect(onClose).toHaveBeenCalledExactlyOnceWith(true)
    expect(gone()).toBe(true)
  })

  test('so does going on from the last step', async () => {
    await open()
    last()
    key('ArrowRight')
    expect(onClose).toHaveBeenCalledExactlyOnceWith(true)
  })

  test('Close recipe does not finish, and focus returns to the opener', async () => {
    await open()
    await userEvent.click(button('Close recipe'))
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
    expect(document.activeElement).toBe(button('Open'))
  })

  // Escape and the phone's back gesture.
  test('neither does cancel', async () => {
    await open()
    const cancel = new Event('cancel', { cancelable: true })
    act(() => void dialog().dispatchEvent(cancel))
    expect(cancel.defaultPrevented).toBe(true)
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
    expect(document.activeElement).toBe(button('Open'))
  })

  // A browser can close a modal without asking, on a second Escape.
  test('a close the browser makes itself counts too', async () => {
    await open()
    act(() => dialog().close())
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
    expect(gone()).toBe(true)
  })
})

describe('media', () => {
  test('only the current step has its photo or video', async () => {
    await open()
    expect(document.querySelector('video, .story-media img')).toBeNull()
    key('ArrowRight')
    expect(screen.getByRole('img', { name: 'Photo the sender added for this step' }).getAttribute('src')).toBe('blob:photo')
    expect(screen.getByText('Added by Ari')).toBeTruthy()
    expect(video()).toBeNull()
    key('ArrowRight')
    expect(screen.queryByRole('img', { name: 'Photo the sender added for this step' })).toBeNull()
    expect(video()!.getAttribute('src')).toBe('blob:clip')
    expect(video()!.getAttribute('aria-label')).toBe('Video the sender added for this step')
    expect([video()!.muted, video()!.loop, video()!.controls, video()!.autoplay]).toEqual([true, true, true, true])
    expect(video()!.hasAttribute('playsinline')).toBe(true)
  })

  test('in a preview the sender is you', async () => {
    render(<StoryViewer title="Eggs" from={{ ...ARI, name: 'You' }} steps={[STEPS[1]]} preview onClose={onClose} />)
    expect(screen.getByText('Added by you')).toBeTruthy()
  })

  test('under reduced motion a video waits to be started', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    await open({ steps: [STEPS[2]] })
    expect(video()!.autoplay).toBe(false)
    expect(video()!.controls).toBe(true)
  })

  test('a photo that cannot load says so in its place, and the step carries on', async () => {
    await open({ steps: [STEPS[1]] })
    fireEvent.error(screen.getByRole('img', { name: 'Photo the sender added for this step' }))
    expect(screen.getByText("This photo can't be shown here.")).toBeTruthy()
    expect(document.querySelector('.story-media img')).toBeNull()
    expect(screen.queryByText('Added by Ari')).toBeNull()
    expect(screen.getByRole('img', { name: 'Ari, fry' })).toBeTruthy()
  })

  test('a file with no address is shown as one that cannot load', async () => {
    await open({
      steps: [
        { text: 'Fry them', action: 'fry', media: { url: null, type: 'image' } },
        { text: 'Serve', action: 'serve', media: { url: null, type: 'video' } },
      ],
    })
    expect(screen.getByText("This photo can't be shown here.")).toBeTruthy()
    expect(document.querySelector('.story-media img')).toBeNull()
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Fry them')
    key('ArrowRight')
    expect(screen.getByText("This video can't play here.")).toBeTruthy()
    expect(video()).toBeNull()
  })

  test("one that failed doesn't hide the next step's", async () => {
    await open({ steps: [STEPS[1], { ...STEPS[2], media: { url: 'blob:next', type: 'image' } }] })
    const photo = () => screen.getByRole('img', { name: 'Photo the sender added for this step' })
    fireEvent.error(photo())
    key('ArrowRight')
    expect(photo().getAttribute('src')).toBe('blob:next')
  })

  test('so does a video', async () => {
    await open({ steps: [STEPS[2]] })
    fireEvent.error(video()!)
    expect(screen.getByText("This video can't play here.")).toBeTruthy()
    expect(video()).toBeNull()
  })

  // A browser without the picture's codec (HEVC) can still load the sound, with no error.
  test('and a video with no picture', async () => {
    await open({ steps: [STEPS[2]] })
    fireEvent.loadedMetadata(video()!)
    expect(screen.getByText("This video can't play here.")).toBeTruthy()
  })
})
