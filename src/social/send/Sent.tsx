import { useState } from 'react'
import { Link } from 'react-router'
import { faceUrl, type Person } from '../api.ts'
import Figure from '../figure/Figure.tsx'
import StoryViewer from '../viewer/StoryViewer.tsx'
import { useStepMedia } from './step-media-context.ts'
import type { Draft } from './useDraft.ts'

/** "A", "A and B" or "A, B and C". From five names on, the first three and how many more. */
function joinNames(names: string[]): string {
  const shown = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} others`] : names
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown.join('')
}

type Props = { me: Person; recipe: Draft; to: Person[]; onAnother(): void }

/** The confirmation after a send. */
export default function Sent({ me, recipe, to, onAnother }: Props) {
  const { media } = useStepMedia()
  const [previewing, setPreviewing] = useState(false)
  const head = me.faceKey ? faceUrl(me.id, me.faceKey) : null

  /** The recipe as friends get it. A photo that is no longer on the page is left out. */
  const steps = () =>
    recipe.steps.map(({ id, text, action }) => {
      const file = media[id]
      return { text, action, ...(file?.status === 'ready' && { media: { url: file.url, type: file.type } }) }
    })

  return (
    <>
      <div className="card sent">
        <Figure action="serve" head={head} size={220} label="You, serving a plate" />
        <h2 className="sent-title" tabIndex={-1}>
          {to.length > 0 ? `Sent to ${joinNames(to.map((p) => p.name))}.` : 'Sent.'}
        </h2>
        <p>They get one watch.</p>
        <div className="sent-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setPreviewing(true)}>
            Preview what they see
          </button>
          <Link to="/" className="btn btn-secondary">
            Go to feed
          </Link>
          <button type="button" className="btn btn-primary" onClick={onAnother}>
            Send another
          </button>
        </div>
      </div>
      {/* Beside the card, so that the card's styles don't reach into the viewer. */}
      {previewing && (
        <StoryViewer title={recipe.title.trim()} from={{ ...me, name: 'You' }} steps={steps()} preview onClose={() => setPreviewing(false)} />
      )}
    </>
  )
}
