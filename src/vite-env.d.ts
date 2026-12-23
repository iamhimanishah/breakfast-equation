interface ImportMetaEnv {
  /** The Worker's address (docs/deploy-worker.md). Unset: the site shows no Worker buttons. */
  readonly VITE_WORKER_URL?: string
  /** 'on': the social app. 'off': today's tool. Unset: social app in dev only. */
  readonly VITE_SOCIAL_APP?: string
  /** Public Google OAuth client ID for sign-in. */
  readonly VITE_GOOGLE_CLIENT_ID?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
