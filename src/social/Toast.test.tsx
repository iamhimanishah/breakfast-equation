// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import Toasts from './Toast.tsx'
import { clearToasts, pushToast, setToastOwner } from './toasts.ts'

const region = () => document.querySelector<HTMLElement>('.toasts')!
const shown = () => within(region()).queryAllByRole('listitem')

function mount() {
  render(
    <MemoryRouter>
      <Toasts />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  clearToasts()
  setToastOwner('u1')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.querySelectorAll('body > dialog').forEach((d) => d.remove())
})

test('the toast is a polite live region, closes by its button and by itself after 8 s', () => {
  mount()
  expect(region().getAttribute('aria-live')).toBe('polite')
  expect(shown()).toHaveLength(0)
  act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' }))
  expect(shown()).toHaveLength(1)
  fireEvent.click(within(region()).getByRole('button', { name: 'Close' }))
  expect(shown()).toHaveLength(0)
  expect(region()).toBeTruthy()

  act(() => pushToast('u1', { kind: 'recipe', name: 'Bo', title: 'Ham' }))
  act(() => vi.advanceTimersByTime(7_999))
  expect(shown()).toHaveLength(1)
  act(() => vi.advanceTimersByTime(1))
  expect(shown()).toHaveLength(0)
})

test('a recipe toast says who sent what, with the title in <bdi>, and links to the Inbox', () => {
  mount()
  act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' }))
  const toast = shown()[0]
  expect(toast.textContent).toContain('Ari sent you Eggs')
  const title = toast.querySelector('bdi')!
  expect(title.textContent).toBe('Eggs')
  expect(title.getAttribute('dir')).toBe('auto')
  expect(within(toast).getByText('Ari').getAttribute('dir')).toBe('auto')
  expect(within(toast).getByRole('link', { name: 'View in Inbox' }).getAttribute('href')).toBe('/inbox')
})

test('a ready toast says whose recipe is waiting, with the name in dir auto, and links to the Inbox', () => {
  mount()
  act(() => pushToast('u1', { kind: 'ready', name: 'Ari', face: null }))
  const toast = shown()[0]
  expect(toast.textContent).toContain('Your recipe from Ari is ready to watch in Inbox.')
  expect(within(toast).getByText('Ari').getAttribute('dir')).toBe('auto')
  expect(within(toast).getByRole('link', { name: 'View in Inbox' }).getAttribute('href')).toBe('/inbox')
})

test('a watched toast says the recipe is gone, with the title in <bdi> and the name in dir auto under it, and no link', () => {
  mount()
  act(() => pushToast('u1', { kind: 'watched', title: 'Eggs', name: 'Ari' }))
  const toast = shown()[0]
  expect(toast.querySelector('.toast-text')!.textContent).toBe("Recipe watched. It's gone now. Eggs from Ari")
  const sub = toast.querySelector('.toast-sub')!
  expect(sub.textContent).toBe('Eggs from Ari')
  const title = sub.querySelector('bdi')!
  expect(title.textContent).toBe('Eggs')
  expect(title.getAttribute('dir')).toBe('auto')
  expect(within(toast).getByText('Ari').getAttribute('dir')).toBe('auto')
  expect(within(toast).queryByRole('link')).toBeNull()
  expect(toast.querySelector('.toast-head')).toBeNull()
  expect(within(toast).getByRole('button', { name: 'Close' })).toBeTruthy()
})

test('a watched toast does not take focus, and closes by itself after 8 s', () => {
  mount()
  const before = document.activeElement
  act(() => pushToast('u1', { kind: 'watched', title: 'Eggs', name: 'Ari' }))
  expect(shown()).toHaveLength(1)
  expect(document.activeElement).toBe(before)
  act(() => vi.advanceTimersByTime(8_000))
  expect(shown()).toHaveLength(0)
})

test('a watched toast for someone else is never shown', () => {
  mount()
  act(() => pushToast('u2', { kind: 'watched', title: 'Eggs', name: 'Ari' }))
  expect(shown()).toHaveLength(0)
})

test("a ready toast for someone else is never shown", () => {
  mount()
  act(() => pushToast('u2', { kind: 'ready', name: 'Ari', face: null }))
  expect(shown()).toHaveLength(0)
})

describe('a failed send', () => {
  test.each([
    [['Ari'], "Your recipe to Ari didn't send."],
    [['Ari', 'Bo'], "Your recipe to Ari and 1 other didn't send."],
    [['Ari', 'Bo', 'Cy'], "Your recipe to Ari and 2 others didn't send."],
  ])('to %j says so, with a link to Send', (names, said) => {
    mount()
    act(() => pushToast('u1', { kind: 'unsent', names }))
    const toast = shown()[0]
    expect(toast.querySelector('p')!.textContent).toBe(said)
    expect(within(toast).getByText('Ari').getAttribute('dir')).toBe('auto')
    expect(within(toast).getByRole('link', { name: 'Try again' }).getAttribute('href')).toBe('/send')
  })
})

test('at most 3 show, and the oldest goes first', () => {
  mount()
  act(() => {
    for (const title of ['A', 'B', 'C', 'D']) pushToast('u1', { kind: 'recipe', name: 'Ari', title })
  })
  expect(shown().map((t) => t.querySelector('bdi')!.textContent)).toEqual(['B', 'C', 'D'])
})

test('the timer waits while the toast is hovered or focused, then goes on from where it was', () => {
  mount()
  act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' }))
  act(() => vi.advanceTimersByTime(5_000))
  fireEvent.mouseEnter(shown()[0])
  act(() => vi.advanceTimersByTime(20_000))
  expect(shown()).toHaveLength(1)
  fireEvent.mouseLeave(shown()[0])
  act(() => vi.advanceTimersByTime(2_999))
  expect(shown()).toHaveLength(1)

  const close = within(shown()[0]).getByRole('button', { name: 'Close' })
  act(() => close.focus())
  act(() => vi.advanceTimersByTime(20_000))
  expect(shown()).toHaveLength(1)
  act(() => close.blur())
  act(() => vi.advanceTimersByTime(1))
  expect(shown()).toHaveLength(0)
})

describe('a toast nobody can see waits', () => {
  /** What changes in the document is seen in a microtask. */
  const change = (run: () => void) => act(async () => run())
  const dialog = () => document.body.appendChild(document.createElement('dialog'))
  const hide = (hidden: boolean) => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden)
    document.dispatchEvent(new Event('visibilitychange'))
  }
  /** Still there after `ms`, and gone 1 ms later. */
  const closesAfter = (ms: number) => {
    act(() => vi.advanceTimersByTime(ms - 1))
    expect(shown()).toHaveLength(1)
    act(() => vi.advanceTimersByTime(1))
    expect(shown()).toHaveLength(0)
  }
  const push = () => act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' }))

  test('while a dialog is open, and closes 8 s after the dialog does', async () => {
    mount()
    const d = dialog()
    await change(() => d.setAttribute('open', ''))
    push()
    act(() => vi.advanceTimersByTime(20_000))
    expect(shown()).toHaveLength(1)
    await change(() => d.removeAttribute('open'))
    closesAfter(8_000)
  })

  test('with the time it had left, when a dialog opens over it and is then taken out of the page', async () => {
    mount()
    const d = dialog()
    push()
    act(() => vi.advanceTimersByTime(5_000))
    await change(() => d.setAttribute('open', ''))
    act(() => vi.advanceTimersByTime(20_000))
    expect(shown()).toHaveLength(1)
    await change(() => d.remove())
    closesAfter(3_000)
  })

  test('while the page is hidden, and closes 8 s after it is visible again', async () => {
    mount()
    await change(() => hide(true))
    push()
    act(() => vi.advanceTimersByTime(20_000))
    expect(shown()).toHaveLength(1)
    await change(() => hide(false))
    closesAfter(8_000)
  })

  test('still while hovered, after the dialog has closed', async () => {
    mount()
    const d = dialog()
    await change(() => d.setAttribute('open', ''))
    push()
    fireEvent.mouseEnter(shown()[0])
    await change(() => d.removeAttribute('open'))
    act(() => vi.advanceTimersByTime(20_000))
    expect(shown()).toHaveLength(1)
    fireEvent.mouseLeave(shown()[0])
    closesAfter(8_000)
  })
})

test('with reduced motion a toast does not slide or fade in', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)', addEventListener() {}, removeEventListener() {} }))
  mount()
  act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' }))
  expect(shown()[0].classList.contains('toast-in')).toBe(false)
})

test('without reduced motion a toast slides in', () => {
  mount()
  act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' }))
  expect(shown()[0].classList.contains('toast-in')).toBe(true)
})

describe('focus when a toast is closed by hand', () => {
  /** The toasts beside a page with a heading and a button to come from. */
  /** On `path`, so that a toast link to it changes no page. */
  function mountWithPage(showButton = true, path = '/') {
    const view = render(
      <MemoryRouter initialEntries={[path]}>
        <main className="shell-main">
          <h1 tabIndex={-1}>Feed</h1>
          {showButton && <button type="button">Before</button>}
        </main>
        <Toasts />
      </MemoryRouter>,
    )
    return view
  }
  const closeOf = (n: number) => within(shown()[n]).getByRole('button', { name: 'Close' })
  const before = () => screen.getByRole('button', { name: 'Before' })
  /** Focuses `el` from the Before button, as Tab would. */
  const tabTo = (el: HTMLElement) => {
    act(() => before().focus())
    act(() => el.focus())
  }
  const closeBy = (el: HTMLElement) => {
    fireEvent.click(el)
    act(() => vi.advanceTimersByTime(0))
  }

  test('goes to the close button of another toast that is still showing', () => {
    mountWithPage()
    act(() => {
      pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' })
      pushToast('u1', { kind: 'recipe', name: 'Bo', title: 'Ham' })
    })
    tabTo(closeOf(1))
    closeBy(closeOf(1))
    expect(shown()).toHaveLength(1)
    expect(document.activeElement).toBe(closeOf(0))
  })

  test("by the link's Enter, on the page it goes to, goes to another toast's close button too", () => {
    mountWithPage(true, '/send')
    act(() => {
      pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' })
      pushToast('u1', { kind: 'unsent', names: ['Bo'] })
    })
    const link = within(shown()[1]).getByRole('link', { name: 'Try again' })
    tabTo(link)
    closeBy(link)
    expect(document.activeElement).toBe(closeOf(0))
  })

  test('goes back to where focus was before it entered the toasts', () => {
    mountWithPage()
    act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' }))
    tabTo(closeOf(0))
    closeBy(closeOf(0))
    expect(document.activeElement).toBe(before())
  })

  test("by the link's Enter, on the page it goes to, goes back there as well", () => {
    mountWithPage(true, '/inbox')
    act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' }))
    const link = within(shown()[0]).getByRole('link', { name: 'View in Inbox' })
    tabTo(link)
    closeBy(link)
    expect(document.activeElement).toBe(before())
  })

  test('goes to the main heading when that element is gone', () => {
    const view = mountWithPage()
    act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' }))
    tabTo(closeOf(0))
    view.rerender(
      <MemoryRouter>
        <main className="shell-main">
          <h1 tabIndex={-1}>Feed</h1>
        </main>
        <Toasts />
      </MemoryRouter>,
    )
    closeBy(closeOf(0))
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Feed' }))
  })

  test('goes to the main heading when focus came from nowhere', () => {
    mountWithPage(false)
    act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' }))
    act(() => closeOf(0).focus())
    closeBy(closeOf(0))
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Feed' }))
  })

  test('closing by the timer never moves focus', () => {
    mountWithPage()
    act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'Eggs' }))
    act(() => vi.advanceTimersByTime(4_000))
    act(() => pushToast('u1', { kind: 'recipe', name: 'Bo', title: 'Ham' }))
    act(() => before().focus())
    act(() => vi.advanceTimersByTime(4_000))
    expect(shown()).toHaveLength(1)
    expect(document.activeElement).toBe(before())
    act(() => vi.advanceTimersByTime(4_000))
    expect(shown()).toHaveLength(0)
    expect(document.activeElement).toBe(before())
  })
})

describe('whose toasts show', () => {
  test("a toast for someone who isn't signed in here is dropped", () => {
    mount()
    act(() => pushToast('u2', { kind: 'unsent', names: ['Ari'] }))
    expect(shown()).toHaveLength(0)
    act(() => setToastOwner(null))
    act(() => pushToast('u1', { kind: 'unsent', names: ['Ari'] }))
    expect(shown()).toHaveLength(0)
    act(() => setToastOwner('u1'))
    act(() => pushToast('u1', { kind: 'unsent', names: ['Ari'] }))
    expect(shown()).toHaveLength(1)
  })
})

describe('a toast pushed out by the cap', () => {
  function mountWithPage() {
    render(
      <MemoryRouter>
        <main>
          <h1 tabIndex={-1}>Feed</h1>
          <button type="button">Before</button>
        </main>
        <Toasts />
      </MemoryRouter>,
    )
  }
  const titles = () => shown().map((t) => t.querySelector('bdi')!.textContent)

  test('with focus in it gives focus to the close button of another toast', () => {
    mountWithPage()
    act(() => {
      for (const title of ['A', 'B', 'C']) pushToast('u1', { kind: 'recipe', name: 'Ari', title })
    })
    act(() => screen.getByRole('button', { name: 'Before' }).focus())
    act(() => within(shown()[0]).getByRole('button', { name: 'Close' }).focus())
    act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'D' }))
    act(() => vi.advanceTimersByTime(0))
    expect(titles()).toEqual(['B', 'C', 'D'])
    expect(document.activeElement).toBe(within(shown()[0]).getByRole('button', { name: 'Close' }))
  })

  test('without focus in it moves no focus', () => {
    mountWithPage()
    act(() => {
      for (const title of ['A', 'B', 'C']) pushToast('u1', { kind: 'recipe', name: 'Ari', title })
    })
    const before = screen.getByRole('button', { name: 'Before' })
    act(() => before.focus())
    act(() => pushToast('u1', { kind: 'recipe', name: 'Ari', title: 'D' }))
    act(() => vi.advanceTimersByTime(0))
    expect(document.activeElement).toBe(before)
  })
})
