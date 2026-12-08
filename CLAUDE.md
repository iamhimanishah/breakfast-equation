# breakfast-equation

Open-source (MIT) recipe nutrition tool on GitHub Pages. Paste a recipe, get macros, fiber, micronutrients and a per-ingredient breakdown from USDA data, with every assumption shown.

## Working rules (these override any skill)

- Claude may open PRs and push review fixes without asking; only Himani merges. (Himani, 2026-12-03)
- Every PR follows `.github/pull_request_template.md`:
  - a link to the Linear issue (project "breakfast-equation", team HIM)
  - a problem statement
  - what changed
  - the testing done, including what was not tested
- Every nutrition number must come from a cited source: bundled USDA FoodData Central data, USDA Branded Foods, or a label. LLM estimates are allowed only as a flagged fallback, with a disclaimer shown to the user.
- No API keys in the client bundle. OpenAI and USDA keys live only in the Cloudflare Worker.
- No em dashes in any copy, docs, code comments or commit messages in project-authored files. Vendored `.claude/skills/`, `.claude/references/`, `.claude/agents/` and `.claude/commands/` are exempt (except the project's own `.claude/commands/review-loop.md`).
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
| Stress-test a plan | `grill-me` / `grilling` (on request: "grill me") |
| UI work | `frontend-design` for the look, `frontend-ui-engineering` for the build, `accessibility-engineering` |
| Worker and API keys | `security-and-hardening`, `api-and-interface-design` |
| Bundle size, USDA data | `performance-optimization` |
| Pages deploy, GitHub Actions | `ci-cd-and-automation`, `shipping-and-launch` |
| Bugs | `systematic-debugging` |
| Review | `requesting-code-review`, plus `code-review-and-quality`; `code-simplification` to tidy |
| Done | `verification-before-completion`, then `finishing-a-development-branch` |
| Long session | `handoff` (on request) before starting a fresh context |

While writing any code, follow `karpathy-guidelines`: change only what the task needs, no speculative abstractions, and say your assumptions.

Agent Skills slash commands (`/spec`, `/plan`, `/build`, ...) are in `.claude/commands/`. Prefer the Superpowers flow for spec and plan so there is one source of truth; use `/review`, `/a11y`, `/webperf`, `/ship` freely. Reviewer personas are in `.claude/agents/`.

## PR review loop

Every PR goes through `docs/pr-review-loop.md`. Run it with `/review-loop <PR>`:
- A fresh reviewer agent comments, using the skills.
- The author fixes and pushes.
- They repeat, up to 3 rounds, until the reviewer's verdict is APPROVED and the author agrees.
- The PR then gets the `ready-for-merge` label. If there's still no approval after round 3, it gets `needs-human`.
- Everything CodeRabbit raises is addressed before the PR is agreed ready: fixed if still valid, or answered with a reason, with a reply on its thread either way. At the start of every session, check open `ready-for-merge` PRs for late CodeRabbit comments. (Himani, 2026-12-08)

Only Himani merges.

## Git guardrails

`.claude/hooks/block-dangerous-git.sh` (a PreToolUse hook on Bash):
- Blocks common forms of commands that destroy work: force push (`-f`, `--force`, `--mirror`, `+branch`), `reset --hard`, `clean -f`, force branch delete (`-D`, `-df`, `--delete --force`), `checkout .` / `restore .`, `checkout -f`, `switch --discard-changes` and `stash clear`.
- Asks for approval before any `git push`, and before opening or merging a PR, through `gh pr create` / `gh pr merge` (including `gh -R repo pr ...`) or the REST API (`gh api ...pulls` with `-X`, `-f`, `-F` or `--input`). `.claude/settings.json` adds prefix ask rules as a backup.
- Reads each shell segment separately (split at `&&`, `||`, `;`, `|`, `&`), with quotes and parentheses removed, and checks the git subcommand after global options like `-C dir` (a path with spaces, quoted or backslash-escaped, counts as one word; backslash line continuations are joined). So `sh -c 'git push'` asks, and `git commit -m "reset --hard"` is allowed.
- Fails closed: if `jq` is missing or the input can't be parsed, it blocks.

No regex guard is complete: git aliases and commands built from variables get through. Tests: `bash .claude/hooks/test-block-dangerous-git.sh`.

## Vendored skills

- `obra/superpowers` at 22f0b46 (MIT, `.claude/licenses/superpowers-LICENSE`)
- `addyosmani/agent-skills` at 57d90c8 (MIT, `.claude/licenses/agent-skills-LICENSE`)
- `mattpocock/skills` at 58af1d7: `grill-me`, `grilling`, `handoff`, and the git guardrail hook (MIT, `.claude/licenses/mattpocock-skills-LICENSE`)
- `forrestchang/andrej-karpathy-skills` at 2c60614: `karpathy-guidelines` (MIT, `.claude/licenses/karpathy-skills-LICENSE`; upstream ships no LICENSE file)
- `anthropics/skills` at 6e83444: `frontend-design` (Apache 2.0, license inside the skill folder)

To update, re-copy the skill folders from each repo. Or install the plugins in your own Claude Code instead and delete `.claude/skills/`:
`/plugin install superpowers@claude-plugins-official` and `/plugin marketplace add addyosmani/agent-skills` then `/plugin install agent-skills@addy-agent-skills`.
