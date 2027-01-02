// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import Toasts from './Toast.tsx'
import { clearToasts, pushToast } from './toasts.ts'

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
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('the toast is a polite live region, closes by its button and by itself after 8 s', () => {
  mount()
  expect(region().getAttribute('aria-live')).toBe('polite')
  expect(shown()).toHaveLength(0)
  act(() => pushToast({ kind: 'recipe', name: 'Ari', title: 'Eggs' }))
  expect(shown()).toHaveLength(1)
  fireEvent.click(within(region()).getByRole('button', { name: 'Close' }))
  expect(shown()).toHaveLength(0)
  expect(region()).toBeTruthy()

  act(() => pushToast({ kind: 'recipe', name: 'Bo', title: 'Ham' }))
  act(() => vi.advanceTimersByTime(7_999))
  expect(shown()).toHaveLength(1)
  act(() => vi.advanceTimersByTime(1))
  expect(shown()).toHaveLength(0)
})

test('a recipe toast says who sent what, with the title in <bdi>, and links to the Inbox', () => {
  mount()
  act(() => pushToast({ kind: 'recipe', name: 'Ari', title: 'Eggs' }))
  const toast = shown()[0]
  expect(toast.textContent).toContain('Ari sent you Eggs')
  const title = toast.querySelector('bdi')!
  expect(title.textContent).toBe('Eggs')
  expect(title.getAttribute('dir')).toBe('auto')
  expect(within(toast).getByText('Ari').getAttribute('dir')).toBe('auto')
  expect(within(toast).getByRole('link', { name: 'View in Inbox' }).getAttribute('href')).toBe('/inbox')
})

describe('a failed send', () => {
  test.each([
    [['Ari'], "Your recipe to Ari didn't send."],
    [['Ari', 'Bo'], "Your recipe to Ari and 1 other didn't send."],
    [['Ari', 'Bo', 'Cy'], "Your recipe to Ari and 2 others didn't send."],
  ])('to %j says so, with a link to Send', (names, said) => {
    mount()
    act(() => pushToast({ kind: 'unsent', names }))
    const toast = shown()[0]
    expect(toast.querySelector('p')!.textContent).toBe(said)
    expect(within(toast).getByText('Ari').getAttribute('dir')).toBe('auto')
    expect(within(toast).getByRole('link', { name: 'Try again' }).getAttribute('href')).toBe('/send')
  })
})

test('at most 3 show, and the oldest goes first', () => {
  mount()
  act(() => {
    for (const title of ['A', 'B', 'C', 'D']) pushToast({ kind: 'recipe', name: 'Ari', title })
  })
  expect(shown().map((t) => t.querySelector('bdi')!.textContent)).toEqual(['B', 'C', 'D'])
})

test('the timer waits while the toast is hovered or focused, then goes on from where it was', () => {
  mount()
  act(() => pushToast({ kind: 'recipe', name: 'Ari', title: 'Eggs' }))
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

test('with reduced motion a toast does not slide or fade in', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)', addEventListener() {}, removeEventListener() {} }))
  mount()
  act(() => pushToast({ kind: 'recipe', name: 'Ari', title: 'Eggs' }))
  expect(shown()[0].classList.contains('toast-in')).toBe(false)
})

test('without reduced motion a toast slides in', () => {
  mount()
  act(() => pushToast({ kind: 'recipe', name: 'Ari', title: 'Eggs' }))
  expect(shown()[0].classList.contains('toast-in')).toBe(true)
})
