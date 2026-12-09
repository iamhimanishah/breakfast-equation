interface ImportMetaEnv {
  /** The Worker's address (docs/deploy-worker.md). Unset: the site shows no Worker buttons. */
  readonly VITE_WORKER_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
