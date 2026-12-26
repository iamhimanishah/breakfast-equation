// What the tests of the Send page's stages share: the page on a stored draft, its step cards and
// friends, and photos and sends answered by hand. Each test file mocks '../api.ts' and './media.ts'
// itself, and calls setUp before each test.
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createElement, StrictMode } from 'react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import * as api from '../api.ts'
import { AuthContext, type Auth } from '../auth-context.ts'
import { AppRoutes } from '../SocialApp.tsx'
import { prepareMedia } from './media.ts'
import { ingredientRows } from './prefill.ts'
import type { Draft, StepRow } from './useDraft.ts'

export const ME: api.Me = { id: 'u1', name: 'Maya', faceKey: 'k1', onboarded: true, friendsCount: 1, requestCount: 0 }
export const KEY = 'be-send-draft:u1'
/** The rules give 3 steps for this one. */
export const TEXT = '2 eggs\n1 cup milk\n\nMethod\nWhisk the eggs.\nFry them.\nServe.'

export function page(auth: Partial<Auth> = {}) {
  const value: Auth = { status: 'signed_in', me: ME, error: null, retry: vi.fn(), signedIn: vi.fn(), setMe: vi.fn(), signOut: vi.fn(), ...auth }
  const routes = createElement(MemoryRouter, { initialEntries: ['/send'] }, createElement(AppRoutes))
  return createElement(StrictMode, null, createElement(AuthContext, { value }, routes))
}

export const step = (id: string, text: string, over: Partial<StepRow> = {}): StepRow => ({ id, text, action: 'stir', media: false, edit: null, ...over })
export const WHISK = step('s1', 'Whisk the eggs', { action: 'whisk' })
export const FRY = step('s2', 'Fry them')
export const SERVE = step('s3', 'Serve', { action: 'serve' })

/** Opens the page on a draft kept on the device: stage 3 with these steps, unless told otherwise. */
export function open(steps: StepRow[] = [WHISK, FRY, SERVE], over: Partial<Draft> = {}) {
  const { title = 'Eggs', text = TEXT } = over
  const from = { text, title }
  const draft: Draft = { stage: 3, title, filledTitle: '', text, ingredients: ingredientRows(text, title), ingFrom: from, steps, stepsFrom: from, recipients: [], attempt: null, ...over }
  localStorage.setItem(KEY, JSON.stringify({ v: 1, ...draft }))
  return render(page())
}

export const button = (name: string) => screen.getByRole('button', { name })
export const heading = (name: string) => screen.getByRole('heading', { level: 2, name })
export const cards = () => screen.getAllByRole('group', { name: /^Step \d+$/ })
export const card = (n: number) => within(screen.getByRole('group', { name: `Step ${n}` }))
export const action = (n: number) => card(n).getByLabelText('Action') as HTMLSelectElement
export const field = (n: number) => card(n).getByRole('textbox') as HTMLTextAreaElement
export const type = (n: number, value: string) => fireEvent.change(field(n), { target: { value } })
export const inCard = (n: number, name: string) => card(n).getByRole('button', { name })
export const press = (n: number, name: string) => userEvent.click(inCard(n, name))
export const texts = () => cards().map((c) => c.querySelector('p')!.textContent)
/** The draft as saved on the device. */
export function savedDraft(): Draft {
  act(() => void window.dispatchEvent(new Event('pagehide')))
  return JSON.parse(localStorage.getItem(KEY)!)
}
export const saved = () => savedDraft().steps

/** Runs `run` right after the next change of the page is shown, before React has run its effects. */
export const inTheGap = (run: () => void) =>
  new Promise<void>((done) => {
    new MutationObserver((_, observer) => {
      observer.disconnect()
      run()
      done()
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true })
  })

export const PHOTO = new File(['photo'], 'toast.jpg', { type: 'image/jpeg' })
export const CLIP = new File(['video'], 'fry.mp4', { type: 'video/mp4' })
/** The files being prepared, answered by hand: all of them, or the first with a refusal. */
export const picked: { ok(): void; refuse(e: unknown): void }[] = []
export const prepared = () => act(async () => picked.splice(0).forEach((p) => p.ok()))
/** Each upload, answered by hand. */
export const uploads: { signal: AbortSignal; progress(fraction: number): void; answer(key: string): Promise<void> }[] = []

export const pick = (n: number, file = PHOTO) => userEvent.upload(screen.getByRole('group', { name: `Step ${n}` }).querySelector('input')!, file)

/** Gives a step a finished upload, the nth of the test, counted from 0. */
export async function addPhoto(n: number, nth = 0) {
  await pick(n)
  await prepared()
  await uploads[nth].answer(`k${n}`)
}

export const ARI: api.Person = { id: 'f1', name: 'Ari', faceKey: 'k9' }
export const BO: api.Person = { id: 'f2', name: 'Bo', faceKey: null }
export const CY: api.Person = { id: 'f3', name: 'Cy', faceKey: null }
export const listOf = (friends: api.Person[]): api.FriendsList => ({ friends, requests: [], sent: [], invites: [] })

/** Opens the page on stage 4 with these friends to choose from. */
export async function toFriends(friends = [ARI, BO, CY], over: Partial<Draft> = {}) {
  vi.mocked(api.getFriends).mockResolvedValue(listOf(friends))
  const view = open(undefined, { stage: 4, ...over })
  await act(async () => {})
  return view
}

/** From the steps to the friends. */
export async function next() {
  fireEvent.click(button('Next: choose friends'))
  await act(async () => {})
}

/** Opens the page on the steps, gives one a photo, whose preview is blob:1, and goes on to the friends. */
export async function toFriendsWithPhoto(n: number, friends = [ARI]) {
  vi.mocked(api.getFriends).mockResolvedValue(listOf(friends))
  const view = open(undefined, { recipients: ['f1'] })
  await addPhoto(n)
  await next()
  return view
}

/** To another page of the app, or back, by its link in the menu. */
export async function visit(link: string) {
  await userEvent.click(screen.getByRole('link', { name: link }))
  await act(async () => {})
}

export const chip = button
export const pressed = () => screen.queryAllByRole('button', { pressed: true }).map((b) => b.textContent)
export const sendButton = () => screen.getByRole('button', { name: /^Send( to \d+ friends)?$|^Sending$/ })
export const blocked = (b: HTMLElement) => b.getAttribute('aria-disabled') === 'true'

/** Each send, answered by hand. `resolve` does it without act. */
export const sends: { input: api.SendInput; resolve(to: api.Person[]): void; ok(to: api.Person[]): Promise<void>; fail(e: unknown): Promise<void> }[] = []

/** Goes with setUp in a test file that mocks getFriends and sendRecipe too. */
export function setUpSends() {
  vi.mocked(api.getFriends).mockReset()
  sends.length = 0
  vi.mocked(api.sendRecipe)
    .mockReset()
    .mockImplementation(
      (input) =>
        new Promise((resolve, reject) =>
          sends.push({ input, resolve, ok: (to) => act(async () => resolve(to)), fail: (e) => act(async () => reject(e)) }),
        ),
    )
}

export function setUp() {
  localStorage.clear()
  // jsdom has no modal dialogs and no object URLs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
  let made = 0
  URL.createObjectURL = vi.fn(() => `blob:${++made}`)
  URL.revokeObjectURL = vi.fn()

  picked.length = 0
  vi.mocked(prepareMedia)
    .mockReset()
    .mockImplementation(
      (file) =>
        new Promise((resolve, reject) =>
          picked.push({ ok: () => resolve({ blob: file, type: file === CLIP ? 'video' : 'image' }), refuse: reject }),
        ),
    )
  uploads.length = 0
  vi.mocked(api.uploadMedia)
    .mockReset()
    .mockImplementation(
      (blob, onProgress, signal) =>
        new Promise((resolve) =>
          uploads.push({
            signal: signal!,
            progress: (fraction) => act(() => onProgress!(fraction)),
            answer: (key) => act(async () => resolve({ key, type: blob === CLIP ? 'video' : 'image' })),
          }),
        ),
    )
  vi.mocked(api.removeMedia).mockReset().mockResolvedValue(undefined)
  vi.mocked(api.breakdownWithAi).mockReset()
}
