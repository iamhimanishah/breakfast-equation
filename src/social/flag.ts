/** Picks the social app or today's tool. Unset: social app in dev, today's tool in a production build. */
export function socialAppOn(env: { VITE_SOCIAL_APP?: string; DEV: boolean }): boolean {
  const flag = env.VITE_SOCIAL_APP?.trim().toLowerCase()
  if (flag === 'on') return true
  if (flag === 'off') return false
  return env.DEV
}
