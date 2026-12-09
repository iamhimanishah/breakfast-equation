/** OpenAI or USDA failed, timed out or sent something that isn't JSON. */
export class UpstreamError extends Error {
  override name = 'UpstreamError'
}

/** The upstream answered, but the answer is outside what the site can use. */
export class UnreadableError extends Error {
  override name = 'UnreadableError'
}

/** A visitor or site limit refused the call; carries the 429 to send back. */
export class LimitedError extends Error {
  constructor(readonly response: Response) {
    super('limited')
  }
}
