import { Component, lazy, Suspense, type ReactNode } from 'react'
import { socialAppOn } from './social/flag.ts'

const App = lazy(() => (socialAppOn(import.meta.env) ? import('./social/SocialApp.tsx') : import('./App.tsx')))

type BoundaryProps = { children: ReactNode; reload?: () => void }

/** Shows a way out instead of a blank page when the app's code fails to load or render. */
export class LoadBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    const reload = this.props.reload ?? (() => location.reload())
    return (
      <div role="alert" className="load-failed">
        <p>Something didn't load. Reload the page.</p>
        <button type="button" onClick={reload}>
          Reload
        </button>
      </div>
    )
  }
}

/** Today's tool or the social app (VITE_SOCIAL_APP), each loaded as its own chunk. */
export default function Root() {
  return (
    <LoadBoundary>
      <Suspense fallback={null}>
        <App />
      </Suspense>
    </LoadBoundary>
  )
}
