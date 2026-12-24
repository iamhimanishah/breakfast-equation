// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { ACTION_DRAWINGS, ACTIONS, isAction } from './actions.ts'
import Figure from './Figure.tsx'

const HEAD = 'data:image/png;base64,AAAA'

function draw(action: string, head: string | null = null) {
  return render(<Figure action={action} head={head} />).container
}

function armTransforms(container: HTMLElement) {
  return [...container.querySelectorAll('g[transform$="120 105)"]')]
    .map((g) => g.getAttribute('transform'))
}

function stubReducedMotion(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: matches && query === '(prefers-reduced-motion: reduce)',
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.head.querySelectorAll('style').forEach((sheet) => sheet.remove())
})

test('the library holds the 12 actions in order, each with a drawing', () => {
  expect(ACTIONS).toEqual([
    'wave', 'chop', 'mash', 'stir', 'pour', 'toast', 'spread', 'crack', 'whisk', 'flip', 'sprinkle', 'serve',
  ])
  expect(Object.keys(ACTION_DRAWINGS)).toEqual([...ACTIONS])
  for (const action of ACTIONS) {
    const { r, still } = ACTION_DRAWINGS[action]
    expect(r[still], action).toBeTypeOf('number')
  }
  expect(isAction('flip')).toBe(true)
  expect(isAction('juggle')).toBe(false)
  expect(isAction('toString')).toBe(false)
})

test.each(ACTIONS)('%s draws an animated figure', (action) => {
  const svg = draw(action).querySelector('svg.fig-body')!
  expect(svg.getAttribute('viewBox')).toBe('34 10 216 216')
  expect(svg.querySelectorAll('animateTransform').length).toBeGreaterThan(0)
})

test('body lines are 4.5 px with round caps and joins', () => {
  const body = draw('wave').querySelector('line[x1="120"][y1="86"]')!.parentElement!
  expect(body.getAttribute('stroke')).toBe('#0C447C')
  expect(body.getAttribute('stroke-width')).toBe('4.5')
  expect(body.getAttribute('stroke-linecap')).toBe('round')
  expect(body.getAttribute('stroke-linejoin')).toBe('round')
})

test('held tools and props are drawn as SVG elements', () => {
  const container = draw('chop')
  const held = container.querySelector('path[d^="M168 131"]')!
  expect(held.namespaceURI).toBe('http://www.w3.org/2000/svg')
  expect(held.parentElement!.getAttribute('transform')).toBe('rotate(60 120 105)')
  expect(container.querySelector('rect[x="158"][y="150"]')).not.toBeNull()
})

test('a head image is overlaid with class fig-head', () => {
  const img = draw('wave', HEAD).querySelector('img')!
  expect(img.getAttribute('src')).toBe(HEAD)
  expect(img.getAttribute('class')).toBe('fig-head')
})

test('no head shows the blueberry head', () => {
  const container = draw('wave')
  expect(container.querySelector('img')).toBeNull()
  expect(container.querySelector('svg.fig-head circle[fill="#185FA5"]')).not.toBeNull()
})

test('a head image that fails to load gives way to the blueberry head, until the head changes', () => {
  const { container, rerender } = render(<Figure action="wave" head={HEAD} />)
  fireEvent.error(container.querySelector('img')!)
  expect(container.querySelector('img')).toBeNull()
  expect(container.querySelector('svg.fig-head')).not.toBeNull()
  rerender(<Figure action="wave" head="data:image/png;base64,BBBB" />)
  expect(container.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,BBBB')
})

test('an unknown action draws wave', () => {
  const wave = draw('wave').innerHTML
  expect(draw('juggle').innerHTML).toBe(wave)
  expect(draw('toString').innerHTML).toBe(wave)
})

test('action styles only apply inside their own figure', () => {
  for (const action of ACTIONS) {
    const svg = draw(action).querySelector('svg.fig-body')!
    const css = svg.querySelector('style')?.textContent ?? ''
    const rules = css.replace(/@keyframes [a-z-]+\{(?:[^{}]*\{[^{}]*\})*\}/g, '')
    for (const [, selectors] of rules.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
      for (const selector of selectors.split(',')) {
        expect(selector.startsWith(`.fig-act-${action} `), `${action}: ${selector}`).toBe(true)
      }
    }
    expect(svg.classList.contains(`fig-act-${action}`)).toBe(true)
  }
})

test.each(ACTIONS)('with reduced motion %s holds its key pose', (action) => {
  stubReducedMotion(true)
  const container = draw(action)
  const { r, l = [20, 20], still } = ACTION_DRAWINGS[action]
  expect(container.querySelector('animateTransform')).toBeNull()
  expect(armTransforms(container)).toEqual([
    `rotate(${l[still] ?? l[0]} 120 105)`,
    `rotate(${r[still]} 120 105)`,
    ...(ACTION_DRAWINGS[action].held ? [`rotate(${-r[0]} 120 105)`] : []),
  ])
  expect(container.querySelector('style')?.textContent).toMatch(
    new RegExp(`\\.fig-act-${action} \\*\\{animation:\\s*none!important\\}`),
  )
})

test('the still flip holds the pancake in the air, clear of the tilted pan', () => {
  const lifted = '.fig-act-flip .cake{transform:translateY(-34px) rotate(180deg)}'
  expect(draw('flip').querySelector('style')?.textContent).not.toContain(lifted)
  stubReducedMotion(true)
  expect(draw('flip').querySelector('style')?.textContent).toContain(lifted)
})

test.each([
  ['pour', '.stream'],
  ['sprinkle', '.dot'],
  ['stir', '.steam'],
  ['crack', '.yolk'],
])('the still %s shows %s', (action, selector) => {
  stubReducedMotion(true)
  const container = draw(action)
  // jsdom ignores a <style> inside SVG, so apply the same rules from an HTML one.
  const sheet = document.createElement('style')
  sheet.textContent = container.querySelector('svg style')!.textContent
  document.head.append(sheet)
  const parts = container.querySelectorAll(selector)
  expect(parts.length).toBeGreaterThan(0)
  for (const part of parts) expect(getComputedStyle(part).opacity).toBe('1')
})

test('the still crack holds the shell halves open', () => {
  stubReducedMotion(true)
  const css = draw('crack').querySelector('style')?.textContent
  expect(css).toContain('.fig-act-crack .et{transform:translate(-6px,-7px) rotate(-25deg)}')
  expect(css).toContain('.fig-act-crack .eb{transform:translate(6px,6px) rotate(25deg)}')
})

test('the still prop holds the key pose without the system setting', () => {
  const container = render(<Figure action="chop" head={null} still />).container
  expect(container.querySelector('animateTransform')).toBeNull()
  expect(armTransforms(container)[1]).toBe('rotate(-74 120 105)')
})

test('a still figure does not freeze a moving one of the same action', () => {
  const held = render(<Figure action="pour" head={null} still />).container
  const css = held.querySelector('style')!.textContent!
  const rules = css.replace(/@keyframes [a-z-]+\{(?:[^{}]*\{[^{}]*\})*\}/g, '')
  const moving = draw('pour')
  const selectors = [...rules.matchAll(/([^{}]+)\{[^{}]*\}/g)].map(([, selector]) => selector)
  expect(selectors.length).toBeGreaterThan(0)
  for (const selector of selectors) {
    expect(held.querySelector(selector), selector).not.toBeNull()
    expect(moving.querySelector(selector), selector).toBeNull()
  }
})

test('every keyframes name starts with fig-, so none can clash with the page', () => {
  const names = ACTIONS.flatMap((a) => [...(ACTION_DRAWINGS[a].css ?? '').matchAll(/@keyframes ([^{\s]+)/g)].map((m) => m[1]))
  expect(names.length).toBeGreaterThan(0)
  for (const name of names) expect(name).toMatch(/^fig-/)
  // Every animation refers to a prefixed name too.
  const used = ACTIONS.flatMap((a) => [...(ACTION_DRAWINGS[a].css ?? '').matchAll(/animation:([a-z-]+)/g)].map((m) => m[1]))
  expect(used.length).toBeGreaterThan(0)
  for (const name of used) expect(name).toMatch(/^fig-/)
})

test('without reduced motion nothing switches the animations off', () => {
  stubReducedMotion(false)
  const container = draw('pour')
  expect(container.querySelector('animateTransform')).not.toBeNull()
  expect(container.querySelector('style')?.textContent).not.toMatch(/animation:\s*none/)
})

test('a change to the motion setting is picked up', () => {
  let matches = false
  const listeners = new Set<() => void>()
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return matches
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }))
  const { container, unmount } = render(<Figure action="chop" head={null} />)
  expect(container.querySelector('animateTransform')).not.toBeNull()
  act(() => {
    matches = true
    listeners.forEach((listener) => listener())
  })
  expect(container.querySelector('animateTransform')).toBeNull()
  unmount()
  expect(listeners.size).toBe(0)
})

test('a labelled figure is an image with that name', () => {
  render(<Figure action="chop" head={null} label="Maya chopping" />)
  expect(screen.getByRole('img', { name: 'Maya chopping' }).getAttribute('aria-hidden')).toBeNull()
})

test('an unlabelled figure is hidden from assistive tech', () => {
  const figure = draw('chop', HEAD).firstElementChild!
  expect(figure.getAttribute('aria-hidden')).toBe('true')
  expect(figure.getAttribute('role')).toBeNull()
})

test('size defaults to 216', () => {
  const size = (el: Element) => (el as HTMLElement).style.getPropertyValue('--fig-size')
  expect(size(draw('wave').firstElementChild!)).toBe('216px')
  expect(size(render(<Figure action="wave" head={null} size={96} />).container.firstElementChild!)).toBe('96px')
})

test('the size stays overridable from CSS, through className', () => {
  const figure = render(<Figure action="wave" head={null} className="fig-fit" />).container
    .firstElementChild as HTMLElement
  expect(figure.className).toBe('fig fig-fit')
  expect(figure.style.width).toBe('')
  expect(figure.style.height).toBe('')
})
