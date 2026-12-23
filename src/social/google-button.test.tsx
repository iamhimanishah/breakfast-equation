// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const SRC = 'https://accounts.google.com/gsi/client'

type Callback = (response: { credential: string }) => void

let initialize: ReturnType<typeof vi.fn>
let renderButton: ReturnType<typeof vi.fn>

/** A fresh copy of the module, so its load-once state starts empty. */
async function load() {
  vi.resetModules()
  return (await import('./google-button.tsx')).default
}

function gsiScripts(): HTMLScriptElement[] {
  return [...document.querySelectorAll<HTMLScriptElement>(`script[src="${SRC}"]`)]
}

/** Plays the browser's part: Google's script defines window.google, then fires load. */
function finishLoading() {
  ;(window as unknown as { google: unknown }).google = { accounts: { id: { initialize, renderButton } } }
  gsiScripts().at(-1)?.dispatchEvent(new Event('load'))
}

beforeEach(() => {
  initialize = vi.fn()
  renderButton = vi.fn()
})

afterEach(() => {
  vi.unstubAllEnvs()
  for (const s of gsiScripts()) s.remove()
  delete (window as unknown as { google?: unknown }).google
})

test('with no client ID it says sign-in is not set up and loads nothing', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '')
  const GoogleButton = await load()
  render(<GoogleButton onCredential={vi.fn()} />)
  expect(screen.getByText("Google sign-in isn't set up for this build.")).toBeTruthy()
  expect(gsiScripts()).toHaveLength(0)
})

test('loads the script once, initializes once, and passes the credential on', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client-123')
  const GoogleButton = await load()
  const first = vi.fn()
  const { unmount } = render(<GoogleButton onCredential={first} />)
  expect(gsiScripts()).toHaveLength(1)
  finishLoading()
  await vi.waitFor(() => expect(renderButton).toHaveBeenCalledTimes(1))
  expect(initialize).toHaveBeenCalledTimes(1)
  expect(initialize.mock.calls[0][0]).toMatchObject({ client_id: 'client-123' })
  unmount()

  const second = vi.fn()
  render(<GoogleButton onCredential={second} />)
  await vi.waitFor(() => expect(renderButton).toHaveBeenCalledTimes(2))
  expect(gsiScripts()).toHaveLength(1)
  expect(initialize).toHaveBeenCalledTimes(1)

  const callback = initialize.mock.calls[0][0].callback as Callback
  callback({ credential: 'cred' })
  expect(second).toHaveBeenCalledWith('cred')
  expect(first).not.toHaveBeenCalled()
})

test('a script that fails to load offers a retry that loads it again', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client-123')
  const GoogleButton = await load()
  render(<GoogleButton onCredential={vi.fn()} />)
  gsiScripts()[0].dispatchEvent(new Event('error'))
  expect(await screen.findByText("Google sign-in couldn't load. Check your connection and try again.")).toBeTruthy()
  expect(gsiScripts()).toHaveLength(0)

  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(gsiScripts()).toHaveLength(1)
  finishLoading()
  await vi.waitFor(() => expect(renderButton).toHaveBeenCalledTimes(1))
  expect(screen.queryByText(/couldn't load/)).toBeNull()
})

test('keeps focus in the live region across a retry, and on the new Try again if it fails again', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client-123')
  const GoogleButton = await load()
  render(<GoogleButton onCredential={vi.fn()} />)
  gsiScripts()[0].dispatchEvent(new Event('error'))
  const retry = await screen.findByRole('button', { name: 'Try again' })
  const region = retry.closest('[aria-live="polite"]') as HTMLElement
  expect(region).not.toBeNull()
  expect(region.contains(screen.getByText(/couldn't load/))).toBe(true)

  await userEvent.click(retry)
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  // The same region is still mounted and holds focus while the script loads again.
  expect(region.isConnected).toBe(true)
  expect(document.activeElement).toBe(region)

  gsiScripts()[0].dispatchEvent(new Event('error'))
  const again = await screen.findByRole('button', { name: 'Try again' })
  expect(region.contains(again)).toBe(true)
  await vi.waitFor(() => expect(document.activeElement).toBe(again))
  expect(document.activeElement).not.toBe(document.body)
})
