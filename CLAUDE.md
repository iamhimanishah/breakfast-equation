# breakfast-equation

Open-source (MIT) recipe nutrition tool on GitHub Pages. Paste a recipe, get macros, fiber, micronutrients and a per-ingredient breakdown from USDA data, with every assumption shown.

## Working rules (these override any skill)

- Never push to GitHub or open a PR without Himani's explicit approval in chat.
- Every PR follows `.github/pull_request_template.md`:
  - a link to the Linear issue (project "breakfast-equation", team HIM)
  - a problem statement
  - what changed
  - the testing done, including what was not tested
- Every nutrition number must come from a cited source: bundled USDA FoodData Central data, USDA Branded Foods, or a label. LLM estimates are allowed only as a flagged fallback, with a disclaimer shown to the user.
- No API keys in the client bundle. OpenAI and USDA keys live only in the Cloudflare Worker.
- No em dashes in any copy, docs, code comments or commit messages.
- Before a PR, run `npm run build` and `npx oxlint`, and check the page in a browser at desktop and mobile widths.

## Start of every session

Read `.claude/skills/using-superpowers/SKILL.md` before your first response and follow it. (The Superpowers plugin injects this with a session hook; the skills are vendored here, so this line does that job.) Then read `.claude/skills/using-agent-skills/SKILL.md` for the specialist skills.

When a skill says `superpowers:<name>`, it means `.claude/skills/<name>/`.

## How the two skill sets work together

Superpowers owns the process. Agent Skills supplies specialist depth inside it.

| Phase | Use |
|-------|-----|
| Anything new | `brainstorming` (design doc in `docs/superpowers/specs/`, approved before any code) |
| Plan | `writing-plans` (plans in `docs/superpowers/plans/`) |
| Build | `subagent-driven-development` or `executing-plans`, with `test-driven-development` (Superpowers' version; Agent Skills' copy was left out to avoid a name clash) |
| UI work | `frontend-ui-engineering`, `accessibility-engineering` |
| Worker and API keys | `security-and-hardening`, `api-and-interface-design` |
| Bundle size, USDA data | `performance-optimization` |
| Pages deploy, GitHub Actions | `ci-cd-and-automation`, `shipping-and-launch` |
| Bugs | `systematic-debugging` |
| Review | `requesting-code-review`, plus `code-review-and-quality` |
| Done | `verification-before-completion`, then `finishing-a-development-branch` |

Agent Skills slash commands (`/spec`, `/plan`, `/build`, ...) are in `.claude/commands/`. Prefer the Superpowers flow for spec and plan so there is one source of truth; use `/review`, `/a11y`, `/webperf`, `/ship` freely. Reviewer personas are in `.claude/agents/`.

## Vendored skills

- `obra/superpowers` at 22f0b46 (MIT, `.claude/licenses/superpowers-LICENSE`)
- `addyosmani/agent-skills` at 57d90c8 (MIT, `.claude/licenses/agent-skills-LICENSE`)

To update, re-copy `skills/` from each repo. Or install the plugins in your own Claude Code instead and delete `.claude/skills/`:
`/plugin install superpowers@claude-plugins-official` and `/plugin marketplace add addyosmani/agent-skills` then `/plugin install agent-skills@addy-agent-skills`.
