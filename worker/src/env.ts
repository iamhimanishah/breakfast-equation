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
}
