// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import * as api from './api.ts'
import SocialApp from './SocialApp.tsx'

vi.mock('./api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  getMe: vi.fn(),
}))

beforeEach(() => {
  vi.mocked(api.getMe).mockReset().mockResolvedValue(null)
})

test('renders the social app', async () => {
  render(<SocialApp />)
  expect(await screen.findByRole('heading', { name: 'Breakfast Equation' })).toBeTruthy()
})

// Fails with two matches unless the previous test's render was cleaned up.
test('starts each test with an empty page', async () => {
  render(<SocialApp />)
  expect(await screen.findByRole('heading', { name: 'Breakfast Equation' })).toBeTruthy()
})
