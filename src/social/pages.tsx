import type { ReactNode } from 'react'
import { useAuth } from './auth-context.ts'

// Empty states until S3 to S6 fill these pages.

function Page({ title, lede, children }: { title: string; lede: ReactNode; children: ReactNode }) {
  return (
    <>
      <h1 className="page-title" tabIndex={-1}>{title}</h1>
      <p className="page-lede">{lede}</p>
      {children}
    </>
  )
}

export function Feed() {
  return (
    <Page title="Feed" lede="What your friends cooked and shared. Just titles. The recipes stay a surprise.">
      <div className="card empty">
        <p>Nothing here yet. When friends share recipes, they show up here.</p>
      </div>
    </Page>
  )
}

export function Inbox() {
  return (
    <Page title="Inbox" lede="Each recipe plays once. Then it's gone.">
      <div className="card empty">
        <h2 className="empty-title">All caught up</h2>
        <p>No recipes waiting.</p>
      </div>
    </Page>
  )
}

export function Friends() {
  return (
    <Page title="Friends" lede="0 friends. Only friends can receive your recipes.">
      <div className="card empty">
        <p>Invite a friend to start swapping breakfasts.</p>
      </div>
    </Page>
  )
}

export function Send() {
  return (
    <Page title="Send a recipe" lede="Your chef acts out each step. Friends get one watch.">
      <div className="card empty">
        <p>Coming soon.</p>
      </div>
    </Page>
  )
}

export function Profile() {
  const { me } = useAuth()
  return (
    <>
      <h1 className="page-title page-title-solo" tabIndex={-1}>Profile</h1>
      <div className="card empty">
        <p className="profile-name">{me?.name}</p>
        <p>Your chef shows up here once you've taken your face photo.</p>
      </div>
    </>
  )
}
