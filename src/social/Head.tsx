import { useState } from 'react'
import { BlueberryHead } from './Mascot.tsx'

/** A small round face beside a name, so decorative. The blueberry when there is none or it fails. */
export default function Head({ src, size }: { src: string | null; size: number }) {
  const [failed, setFailed] = useState<string | null>(null)
  return src && src !== failed ? (
    <img className="head" src={src} alt="" width={size} height={size} onError={() => setFailed(src)} />
  ) : (
    <BlueberryHead className="head" size={size} />
  )
}
