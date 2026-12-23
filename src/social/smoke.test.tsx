// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import SocialApp from './SocialApp.tsx'

test('renders the social app', () => {
  render(<SocialApp />)
  expect(screen.getByText('Breakfast Equation')).toBeTruthy()
})
