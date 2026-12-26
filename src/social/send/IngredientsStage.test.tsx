// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import * as api from '../api.ts'
import { action, addPhoto, button, card, FRY, heading, open, press, saved, setUp, TEXT, texts, type, WHISK } from './test-kit.ts'

vi.mock('../api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  uploadMedia: vi.fn(),
  removeMedia: vi.fn(),
  breakdownWithAi: vi.fn(),
}))
// Needs a canvas and a video player, which jsdom lacks. media.test.ts covers it.
vi.mock('./media.ts', () => ({ prepareMedia: vi.fn() }))

beforeEach(setUp)

describe('a changed recipe text', () => {
  const question = () => screen.queryByRole('dialog', { name: 'Update the steps?' })
  const choose = (name: string) => userEvent.click(within(question()!).getByRole('button', { name }))

  /** Back to the text, changes it and perhaps the title, and asks for the steps again. */
  function breakDownAgain(text = '2 eggs\n1 cup milk\n\nMethod\nBoil the eggs.\nPeel them.', title = 'Eggs') {
    fireEvent.click(button('Back'))
    fireEvent.click(button('Back'))
    fireEvent.change(screen.getByLabelText('Recipe title'), { target: { value: title } })
    fireEvent.change(screen.getByLabelText('Recipe'), { target: { value: text } })
    fireEvent.click(button('Next: ingredients'))
    fireEvent.click(button('Break it down'))
  }

  test('replaces steps nobody changed without asking', () => {
    open()
    breakDownAgain()
    expect(question()).toBeNull()
    expect(texts()).toEqual(['Boil the eggs', 'Peel them'])
    expect(saved()[0]).toMatchObject({ media: false, edit: null })
  })

  // Under another title the first line is no title line but a step.
  test.each([
    ['together with the text', false],
    ['before the text', true],
  ])('a title changed %s is no change to the steps', (_when, apart) => {
    open([WHISK, FRY], { text: 'Eggs\nWhisk the eggs.\nFry them.' })
    if (apart) breakDownAgain('Eggs\nWhisk the eggs.\nFry them.', 'Brunch')
    expect(texts()).toEqual(['Whisk the eggs', 'Fry them'])
    breakDownAgain('Eggs\nWhisk the eggs.\nFry them.\nServe.', 'Brunch')
    expect(question()).toBeNull()
    expect(texts()).toContain('Serve')
  })

  test.each([
    ['another text', async () => {
      await press(1, 'Edit')
      type(1, 'Whisk')
      await press(1, 'Save')
    }],
    ['a text still being typed', () => press(1, 'Edit')],
    ['another action', () => userEvent.selectOptions(action(1), 'Flip')],
    ['a step added', async () => {
      await userEvent.click(button('Add a step'))
      type(4, 'Eat')
      await press(4, 'Save')
    }],
    ['a step deleted', () => press(3, 'Delete step')],
    ['a photo', () => addPhoto(1)],
    ["the AI's steps", async () => {
      vi.mocked(api.breakdownWithAi).mockResolvedValue([{ text: 'Whisk the eggs', action: 'whisk' }])
      await userEvent.click(button('Use AI'))
    }],
  ])('asks first when there is %s', async (_what, change) => {
    open()
    await change()
    breakDownAgain()
    expect(question()).not.toBeNull()
    expect(within(question()!).getByText('You changed the recipe text. Updating replaces the changes and photos on your steps.')).toBeTruthy()
    expect(screen.getByText('Step 2 of 4')).toBeTruthy()
  })

  test('that gives the same steps keeps changed ones without asking', async () => {
    open()
    await press(3, 'Delete step')
    breakDownAgain(TEXT.replace('1 cup milk', '2 cups milk'))
    expect(question()).toBeNull()
    expect(texts()).toEqual(['Whisk the eggs', 'Fry them'])
  })

  test('Update replaces the steps and deletes their photos', async () => {
    open()
    await addPhoto(1)
    breakDownAgain()
    await choose('Update')
    expect(texts()).toEqual(['Boil the eggs', 'Peel them'])
    expect(document.activeElement).toBe(heading('Your 2 steps'))
    expect(api.removeMedia).toHaveBeenCalledExactlyOnceWith('k1')
    expect(saved().map((s) => s.media)).toEqual([false, false])
  })

  test('Keep my steps goes on with them, and asks once for each change of the text', async () => {
    open()
    await addPhoto(1)
    breakDownAgain()
    await choose('Keep my steps')
    expect(document.activeElement).toBe(heading('Your 3 steps'))
    expect(card(1).getByAltText('Your photo for this step')).toBeTruthy()
    fireEvent.click(button('Back'))
    fireEvent.click(button('Break it down'))
    expect(question()).toBeNull()
    expect(texts()).toEqual(['Whisk the eggs', 'Fry them', 'Serve'])
    breakDownAgain('Method\nToast the bread.')
    expect(question()).not.toBeNull()
  })

  test('closing the question answers neither, and it is asked again', async () => {
    open()
    await press(3, 'Delete step')
    breakDownAgain()
    act(() => (question() as HTMLDialogElement).close())
    expect(document.activeElement).toBe(button('Break it down'))
    expect(screen.getByText('Step 2 of 4')).toBeTruthy()
    fireEvent.click(button('Break it down'))
    expect(question()).not.toBeNull()
  })
})
