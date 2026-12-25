import { useEffect, useState, type ReactNode } from 'react'
import { messageOf, removeMedia, uploadMedia } from '../api.ts'
import { prepareMedia } from './media.ts'
import { StepMediaContext, type StepMedia } from './step-media-context.ts'

/** What to undo when a step lets go of its file. `stop` is aborted from then on. */
type Held = { stop: AbortController; url?: string; key?: string }

/** Stops a step's upload and frees its preview. Returns the key if the upload had finished. */
function letGo(held: Map<string, Held>, stepId: string): string | undefined {
  const mine = held.get(stepId)
  held.delete(stepId)
  mine?.stop.abort()
  if (mine?.url) URL.revokeObjectURL(mine.url)
  return mine?.key
}

/** Deletes a finished upload from the Worker. Quiet on failure: the daily cleanup gets what is left. */
function takeBack(key: string | undefined) {
  if (key) removeMedia(key).catch(() => {})
}

/**
 * Holds the photos and videos of one person's unsent recipe, by step id. It sits above the routes, so
 * a look at another page neither loses a file nor stops its upload.
 */
export function StepMediaProvider({ children }: { children: ReactNode }) {
  const [media, setMedia] = useState<Readonly<Record<string, StepMedia>>>({})
  const [held] = useState(() => new Map<string, Held>())

  useEffect(
    () => () => {
      for (const stepId of held.keys()) letGo(held, stepId)
    },
    [held],
  )

  const show = (stepId: string, next: StepMedia) => setMedia((all) => ({ ...all, [stepId]: next }))

  async function upload(stepId: string, file: File, mine: Held) {
    const { signal } = mine.stop
    try {
      const { blob, type } = await prepareMedia(file)
      if (signal.aborted) return
      const url = URL.createObjectURL(blob)
      mine.url = url
      show(stepId, { status: 'uploading', type, url, progress: 0 })
      const onProgress = (progress: number) => {
        if (!signal.aborted) show(stepId, { status: 'uploading', type, url, progress })
      }
      const { key } = await uploadMedia(blob, onProgress, signal)
      if (signal.aborted) return takeBack(key)
      mine.key = key
      show(stepId, { status: 'ready', type, url, key })
    } catch (e) {
      if (signal.aborted) return
      letGo(held, stepId)
      show(stepId, { status: 'failed', message: messageOf(e) })
    }
  }

  function attach(stepId: string, file: File) {
    takeBack(letGo(held, stepId))
    const mine: Held = { stop: new AbortController() }
    held.set(stepId, mine)
    show(stepId, { status: 'preparing' })
    void upload(stepId, file, mine)
  }

  function remove(stepId: string) {
    takeBack(letGo(held, stepId))
    setMedia((all) => {
      const { [stepId]: _, ...rest } = all
      return rest
    })
  }

  function clear({ keepUploads = false } = {}) {
    for (const stepId of held.keys()) {
      const key = letGo(held, stepId)
      if (!keepUploads) takeBack(key)
    }
    setMedia({})
  }

  const busy = Object.values(media).some(({ status }) => status === 'preparing' || status === 'uploading')

  return <StepMediaContext value={{ media, attach, remove, clear, busy }}>{children}</StepMediaContext>
}
