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
  // A pointer's click: a screen reader's has detail 0.
  const at = (share: number, on: Element) => fireEvent.click(on, { clientX: window.innerWidth * share, detail: 1 })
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

test('a tap inside the video box, as on its controls, does not move between steps', async () => {
  await open({ steps: [STEPS[0], STEPS[2], STEPS[1]] })
  key('ArrowRight')
  const v = video()!
  v.getBoundingClientRect = () => ({ left: 100, top: 100, right: 300, bottom: 400, width: 200, height: 300, x: 100, y: 100, toJSON() {} })
  // The scroll area as target, with the point inside the video.
  const scroll = document.querySelector('.story-scroll')!
  fireEvent.click(scroll, { clientX: 250, clientY: 200, detail: 1 })
  fireEvent.click(scroll, { clientX: 120, clientY: 390, detail: 1 })
  expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Serve')
})

test('a held key moves nothing', async () => {
  await open()
  key('ArrowRight', undefined, { repeat: true })
  expect(shows(1)).toBe(true)
  key('ArrowRight')
  key('ArrowLeft', undefined, { repeat: true })
  expect(shows(2)).toBe(true)
})

// Screen readers click with no detail, at x = 0, or both.
test.each([
  ['detail 0', { clientX: 10, detail: 0 }],
  ['x = 0', { clientX: 0, clientY: 0, detail: 1 }],
])('a click with %s on the content never goes back', async (_, at) => {
  await open()
  key('ArrowRight')
  fireEvent.click(screen.getByRole('heading', { level: 2 }), at)
  expect(screen.getByRole('heading', { level: 2 }).textContent).not.toBe(STEPS[0].text)
})

test('a real tap in the left part still goes back, and the back button still works by keyboard', async () => {
  await open()
  key('ArrowRight')
  key('ArrowRight')
  fireEvent.click(screen.getByRole('heading', { level: 2 }), { clientX: window.innerWidth * 0.2, detail: 1 })
  expect(shows(2)).toBe(true)
  button('Previous step').focus()
  await userEvent.keyboard('{Enter}')
  expect(shows(1)).toBe(true)
})

test('the dialog is described by the current step words', async () => {
  await open()
  const words = () => document.getElementById(dialog().getAttribute('aria-describedby') ?? '')
  expect(words()?.textContent).toBe('Whisk the eggs')
  key('ArrowRight')
  expect(words()?.textContent).toBe('Fry them')
})

test('names, titles and steps set their own direction', async () => {
  await open()
  // The name and the title set theirs on a <bdi> around the words only: their blocks are as wide as the
  // header, and would take right-to-left words to its far end.
  const isolated = (block: Element) => {
    expect(block.hasAttribute('dir')).toBe(false)
    const bdi = block.firstElementChild!
    expect(bdi.tagName).toBe('BDI')
    expect(bdi.getAttribute('dir')).toBe('auto')
    return bdi.textContent
  }
  expect(isolated(document.querySelector('.story-from')!)).toBe('Ari')
  expect(isolated(document.getElementById(dialog().getAttribute('aria-labelledby')!)!)).toBe('Eggs')
  expect(screen.getByRole('heading', { level: 2 }).getAttribute('dir')).toBe('auto')
  key('ArrowRight')
  const by = screen.getByText('Ari', { selector: 'figcaption bdi' })
  expect(by.parentElement!.textContent).toBe('Added by Ari')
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

test('the hint says how to go on and back, and on the last step only how to go back', async () => {
  await open()
  const hints = () => [...document.querySelectorAll('.story-hint')].map((p) => p.textContent)
  const both = ['Click right or press → for the next step. Click left or press ← to go back.', 'Tap right for the next step, left to go back.']
  expect(hints()).toEqual(both)
  key('ArrowRight')
  expect(hints()).toEqual(both)
  key('ArrowRight')
  expect(hints()).toEqual(['Click left or press ← to go back.', 'Tap left to go back.'])
  key('ArrowLeft')
  expect(hints()).toEqual(both)
})

// Himani, 2027-01-01: a one-step recipe has nowhere to go back to, so it has no hint.
test.each([false, true])('a one-step recipe shows no hint (preview: %s)', async (preview) => {
  await open({ steps: [STEPS[0]], preview })
  expect(screen.getByText('Step 1 of 1')).toBeTruthy()
  expect(document.querySelectorAll('.story-hint')).toHaveLength(0)
  expect(screen.queryByText(/go back/)).toBeNull()
  expect(button(preview ? 'Close preview' : 'Finish recipe')).toBeTruthy()
})

test('a two-step recipe keeps both hints, and the last step says only how to go back', async () => {
  await open({ steps: STEPS.slice(0, 2), preview: true })
  const hints = () => [...document.querySelectorAll('.story-hint')].map((p) => p.textContent)
  expect(hints()).toEqual(['Click right or press → for the next step. Click left or press ← to go back.', 'Tap right for the next step, left to go back.'])
  key('ArrowRight')
  expect(hints()).toEqual(['Click left or press ← to go back.', 'Tap left to go back.'])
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

  // Himani, 2026-12-30: only the button finishes.
  test.each([false, true])('past the last step a tap, a click, the right arrow or Enter does nothing (preview: %s)', async (preview) => {
    await open({ preview })
    last()
    const still = () => {
      expect(onClose).not.toHaveBeenCalled()
      expect(gone()).toBe(false)
    }
    key('ArrowRight')
    still()
    await userEvent.click(button('Next step'))
    still()
    button('Next step').focus()
    await userEvent.keyboard('{Enter}')
    still()
    screen.getByRole('group', { name: 'Step 3 of 3' }).focus()
    await userEvent.keyboard('{Enter}')
    still()
    fireEvent.click(screen.getByRole('heading', { level: 2 }), { clientX: window.innerWidth * 0.8, detail: 1 })
    still()
    expect(shows(3)).toBe(true)
    expect(button('Next step').getAttribute('aria-disabled')).toBe('true')
    expect(button('Next step').tabIndex).toBe(0)
  })

  test('Next step is not disabled before the last step', async () => {
    await open()
    key('ArrowRight')
    expect(button('Next step').getAttribute('aria-disabled')).toBeNull()
  })

  test('onClose is called at most once, even with a late close event', async () => {
    const view = render(<StoryViewer title="Eggs" from={ARI} steps={[STEPS[0]]} onClose={onClose} />)
    await userEvent.click(button('Finish recipe'))
    await userEvent.click(button('Close recipe'))
    const cancel = new Event('cancel', { cancelable: true })
    act(() => void dialog().dispatchEvent(cancel))
    act(() => dialog().close())
    expect(onClose).toHaveBeenCalledExactlyOnceWith(true)
    view.unmount()
    expect(onClose).toHaveBeenCalledOnce()
  })

  test('a late close event after Close recipe does nothing more', async () => {
    render(<StoryViewer title="Eggs" from={ARI} steps={STEPS} onClose={onClose} />)
    await userEvent.click(button('Close recipe'))
    act(() => dialog().close())
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false)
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
    expect(document.querySelector('figcaption')!.textContent).toBe('Added by Ari')
    expect(video()).toBeNull()
    key('ArrowRight')
    expect(screen.queryByRole('img', { name: 'Photo the sender added for this step' })).toBeNull()
    expect(video()!.getAttribute('src')).toBe('blob:clip')
    expect(video()!.getAttribute('aria-label')).toBe('Video the sender added for this step')
    expect([video()!.muted, video()!.loop, video()!.controls, video()!.autoplay]).toEqual([true, true, true, true])
    expect(video()!.hasAttribute('playsinline')).toBe(true)
  })

  test('a video offers no download and no picture in picture', async () => {
    await open({ steps: [STEPS[2]] })
    expect(video()!.getAttribute('controlslist')).toBe('nodownload')
    expect(video()!.hasAttribute('disablepictureinpicture')).toBe(true)
  })

  test('a video that fails while it has focus hands focus to Next step', async () => {
    await open({ steps: [STEPS[2], STEPS[0]] })
    video()!.tabIndex = 0
    video()!.focus()
    fireEvent.error(video()!)
    expect(document.activeElement).toBe(button('Next step'))
  })

  test('a video that fails without focus leaves focus where it is', async () => {
    await open({ steps: [STEPS[2], STEPS[0]] })
    button('Close recipe').focus()
    fireEvent.error(video()!)
    expect(document.activeElement).toBe(button('Close recipe'))
  })

  test("can't be shown is said in the live region, once", async () => {
    await open({ steps: [STEPS[1], { ...STEPS[2], media: { url: null, type: 'video' } }] })
    const live = document.querySelector('[aria-live="polite"]')!
    expect(live.textContent).not.toContain("can't be shown")
    fireEvent.error(screen.getByRole('img', { name: 'Photo the sender added for this step' }))
    expect(live.textContent).toBe("Step 1 of 2Fry themThis photo can't be shown.")
    expect(document.querySelectorAll('[aria-live]').length).toBe(1)
    key('ArrowRight')
    expect(live.textContent).toBe("Step 2 of 2ServeThis video can't be shown.")
    // Read once: the copy on the screen is hidden from screen readers.
    expect(document.querySelector('.story-media-failed')!.getAttribute('aria-hidden')).toBe('true')
  })

  test('going back on step 1 keeps a photo that failed, and says so only once', async () => {
    await open({ steps: [STEPS[1], STEPS[0]] })
    fireEvent.error(screen.getByRole('img', { name: 'Photo the sender added for this step' }))
    key('ArrowLeft')
    fireEvent.click(screen.getByRole('heading', { level: 2 }), { clientX: window.innerWidth * 0.1, detail: 1 })
    await userEvent.click(button('Previous step'))
    expect(document.querySelector('.story-media img')).toBeNull()
    expect(document.querySelector('.story-media-failed')!.textContent).toBe("This photo can't be shown.")
  })

  test("a step whose photo is gone shows the words and This photo can't be shown", async () => {
    await open({ steps: [{ text: 'Top with berries', action: 'serve', media: { url: null, type: 'image' } }] })
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Top with berries')
    expect(document.querySelector('.story-media-failed')!.textContent).toBe("This photo can't be shown.")
    expect(document.querySelector('.story-media img')).toBeNull()
  })

  test('in a preview the sender is you', async () => {
    render(<StoryViewer title="Eggs" from={{ ...ARI, name: 'You' }} steps={[STEPS[1]]} preview onClose={onClose} />)
    expect(document.querySelector('figcaption')!.textContent).toBe('Added by you')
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
    expect(screen.getByText("This photo can't be shown.", { selector: '.story-media-failed' })).toBeTruthy()
    expect(document.querySelector('.story-media img')).toBeNull()
    expect(document.querySelector('figcaption')).toBeNull()
    expect(screen.getByRole('img', { name: 'Ari, fry' })).toBeTruthy()
  })

  test('a file with no address is shown as one that cannot load', async () => {
    await open({
      steps: [
        { text: 'Fry them', action: 'fry', media: { url: null, type: 'image' } },
        { text: 'Serve', action: 'serve', media: { url: null, type: 'video' } },
      ],
    })
    expect(screen.getByText("This photo can't be shown.", { selector: '.story-media-failed' })).toBeTruthy()
    expect(document.querySelector('.story-media img')).toBeNull()
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Fry them')
    key('ArrowRight')
    expect(screen.getByText("This video can't be shown.", { selector: '.story-media-failed' })).toBeTruthy()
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
    expect(screen.getByText("This video can't be shown.", { selector: '.story-media-failed' })).toBeTruthy()
    expect(video()).toBeNull()
  })

  // A browser without the picture's codec (HEVC) can still load the sound, with no error.
  test('and a video with no picture', async () => {
    await open({ steps: [STEPS[2]] })
    fireEvent.loadedMetadata(video()!)
    expect(screen.getByText("This video can't be shown.", { selector: '.story-media-failed' })).toBeTruthy()
  })
})
