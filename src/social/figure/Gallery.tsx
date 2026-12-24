import { useState } from 'react'
import { ACTIONS } from './actions.ts'
import Figure from './Figure.tsx'
import './gallery.css'

// A stand-in for a face photo, drawn here so the repo needs no image file.
const PHOTO_HEAD = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<rect width="100" height="100" fill="#FAEEDA"/>' +
    '<circle cx="50" cy="56" r="36" fill="#D9A47C"/>' +
    '<path d="M12 52 Q8 8 50 8 Q92 8 88 52 Q74 28 50 30 Q26 28 12 52 Z" fill="#412402"/>' +
    '<circle cx="37" cy="52" r="4" fill="#2C2C2A"/><circle cx="63" cy="52" r="4" fill="#2C2C2A"/>' +
    '<path d="M36 70 Q50 82 64 70" stroke="#791F1F" stroke-width="4" stroke-linecap="round" fill="none"/>' +
    '</svg>',
)}`

/** Dev only (/dev/figures): every action with both kinds of head. */
export default function Gallery() {
  const [still, setStill] = useState(false)
  return (
    <main className="gallery">
      <h1 className="page-title">Figures</h1>
      <label className="gallery-toggle">
        <input type="checkbox" checked={still} onChange={(e) => setStill(e.target.checked)} />
        Reduced motion
      </label>
      <ul className="gallery-grid">
        {ACTIONS.map((action) => (
          <li key={action} className="card gallery-card">
            <h2>{action}</h2>
            <div className="gallery-pair">
              <Figure action={action} head={null} size={156} still={still} label={`${action}, blueberry head`} />
              <Figure action={action} head={PHOTO_HEAD} size={156} still={still} label={`${action}, photo head`} />
            </div>
          </li>
        ))}
      </ul>
    </main>
  )
}
