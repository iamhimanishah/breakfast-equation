import type { Env } from './env.ts'
import { UnreadableError, UpstreamError } from './errors.ts'

/** One Chat Completions call with a strict JSON schema; returns the parsed reply. */
export async function callOpenAI<T>(env: Env, system: string, user: string, schema: object, timeoutMs = 10_000): Promise<T> {
  let res: Response
  try {
    res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        response_format: { type: 'json_schema', json_schema: { name: 'reply', strict: true, schema } },
        // A small job: keep the model's thinking and its reply short, which also bounds cost per call.
        reasoning_effort: 'low',
        max_completion_tokens: 1000,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (e) {
    throw new UpstreamError(`OpenAI request failed: ${(e as Error).name}`)
  }
  if (!res.ok) throw new UpstreamError(`OpenAI answered ${res.status}`)
  let content: string | undefined
  try {
    const data = (await res.json()) as { choices?: { message?: { content?: string | null; refusal?: string | null } }[] }
    const message = data.choices?.[0]?.message
    if (message?.refusal) throw new UnreadableError('OpenAI refused')
    content = message?.content ?? undefined
  } catch (e) {
    if (e instanceof UnreadableError) throw e
    throw new UpstreamError('OpenAI sent something that is not JSON')
  }
  if (!content) throw new UpstreamError('OpenAI sent an empty reply')
  try {
    return JSON.parse(content) as T
  } catch {
    throw new UnreadableError('OpenAI reply is not JSON')
  }
}
