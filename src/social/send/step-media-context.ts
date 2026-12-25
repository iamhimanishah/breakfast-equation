import { createContext, useContext } from 'react'

/** A step's photo or video, from the pick to the finished upload. `url` shows the prepared file. */
export type StepMedia =
  | { status: 'preparing' }
  | { status: 'uploading'; type: 'image' | 'video'; url: string; progress: number }
  | { status: 'ready'; type: 'image' | 'video'; url: string; key: string }
  | { status: 'failed'; message: string }

type StepMediaStore = {
  /** By step id. */
  media: Readonly<Record<string, StepMedia>>
  /** Prepares a file and uploads it, in place of what the step has. */
  attach(stepId: string, file: File): void
  /** Takes the step's file away: stops its upload, or deletes a finished one from the Worker. */
  remove(stepId: string): void
  /** The same for every step. With keepUploads, for after a send, finished uploads stay on the Worker. */
  clear(options?: { keepUploads?: boolean }): void
  /** Something is being prepared or uploaded. */
  busy: boolean
}

/** Filled by StepMediaProvider (step-media.tsx). */
export const StepMediaContext = createContext<StepMediaStore | null>(null)

export function useStepMedia(): StepMediaStore {
  const store = useContext(StepMediaContext)
  if (!store) throw new Error('useStepMedia needs a StepMediaProvider')
  return store
}
