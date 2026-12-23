// Vite fires vite:preloadError on window when a lazy chunk fails to load: a network flake, or a
// chunk removed by a redeploy while an old index.html is cached. One reload fetches a fresh
// index.html. A sessionStorage flag allows one reload per tab session, so it can never loop; a
// second failure falls through to the error boundary in Root.tsx.
const KEY = 'breakfast-equation:chunk-reload'

export function reloadOnce(event: Event, reload: () => void = () => location.reload()): void {
  try {
    if (sessionStorage.getItem(KEY)) return
    sessionStorage.setItem(KEY, '1')
  } catch {
    // Without storage there is no loop guard, so leave it to the error boundary.
    return
  }
  event.preventDefault()
  reload()
}
