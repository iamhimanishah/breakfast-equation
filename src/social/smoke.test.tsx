// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import SocialApp from './SocialApp.tsx'

test('renders the social app', () => {
  render(<SocialApp />)
  expect(screen.getByText('Breakfast Equation')).toBeTruthy()
})

// Fails with two matches unless the previous test's render was cleaned up.
test('starts each test with an empty page', () => {
  render(<SocialApp />)
  expect(screen.getByText('Breakfast Equation')).toBeTruthy()
})
