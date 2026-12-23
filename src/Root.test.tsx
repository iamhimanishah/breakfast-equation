// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { LoadBoundary } from './Root.tsx'

afterEach(() => vi.restoreAllMocks())

function Broken(): never {
  throw new Error('Failed to fetch dynamically imported module')
}

test('a failed load shows a message and a Reload button', async () => {
  // React reports errors caught by a boundary on console.error.
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const reload = vi.fn()
  render(
    <LoadBoundary reload={reload}>
      <Broken />
    </LoadBoundary>,
  )
  expect(screen.getByRole('alert').textContent).toContain("Something didn't load. Reload the page.")
  await userEvent.click(screen.getByRole('button', { name: 'Reload' }))
  expect(reload).toHaveBeenCalledTimes(1)
})

test('renders its children when nothing fails', () => {
  render(
    <LoadBoundary>
      <p>fine</p>
    </LoadBoundary>,
  )
  expect(screen.getByText('fine')).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})
