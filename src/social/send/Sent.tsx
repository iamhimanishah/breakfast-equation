import { Link } from 'react-router'
import type { Person } from '../api.ts'
import Figure from '../figure/Figure.tsx'

/** "A", "A and B" or "A, B and C". From five names on, the first three and how many more. */
function joinNames(names: string[]): string {
  const shown = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} others`] : names
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown.join('')
}

type Props = { to: Person[]; head: string | null; onAnother(): void }

/** The confirmation after a send. */
export default function Sent({ to, head, onAnother }: Props) {
  return (
    <div className="card sent">
      <Figure action="serve" head={head} size={220} label="You, serving a plate" />
      <h2 className="sent-title" tabIndex={-1}>
        {to.length > 0 ? `Sent to ${joinNames(to.map((p) => p.name))}.` : 'Sent.'}
      </h2>
      <p>They get one watch.</p>
      <div className="sent-actions">
        <Link to="/" className="btn btn-secondary">
          Go to feed
        </Link>
        <button type="button" className="btn btn-primary" onClick={onAnother}>
          Send another
        </button>
      </div>
    </div>
  )
}
