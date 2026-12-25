/** The Worker's secrets, variables and bindings (see wrangler.jsonc). */
export interface Env {
  /** Secret. */
  OPENAI_API_KEY: string
  /** Secret: the api.data.gov key for USDA FoodData Central. */
  FDC_API_KEY: string
  /** OpenAI's most efficient current model, as a plain variable so it can change without code. */
  OPENAI_MODEL: string
  /** Comma-separated origins allowed to call the Worker from a browser. */
  ALLOWED_ORIGINS: string
  /** AI calls allowed per UTC day, site-wide. */
  DAILY_AI_CAP: string
  /** AI breakdowns allowed per person per UTC day; 10 when unset, and 0 turns them off. */
  DAILY_AI_PER_USER?: string
  /** USDA calls allowed per hour, site-wide (USDA blocks the key past 1,000). */
  HOURLY_USDA_CAP: string
  /** 10 AI calls per visitor per 60 s. */
  AI_LIMITER: RateLimit
  /** 20 brand searches per visitor per 60 s. */
  USDA_LIMITER: RateLimit
  /** The site-wide cap counter. */
  CAPS: DurableObjectNamespace
  /** The 24-hour reply cache, keyed by hashes. */
  CACHE: DurableObjectNamespace
  /** The social app's database (tables in migrations/). */
  DB: D1Database
  /** The social app's uploaded files. */
  MEDIA: R2Bucket
  /** The Google OAuth client that sign-in tokens must be issued to. */
  GOOGLE_CLIENT_ID: string
  /** Secret. The site owner's email: may sign up without an invite. */
  OWNER_EMAIL: string
  /** The origin the social app is served from. */
  APP_ORIGIN: string
  /** Local testing only, from .dev.vars. Never set in wrangler.jsonc. */
  DEV_AUTH?: string
}
