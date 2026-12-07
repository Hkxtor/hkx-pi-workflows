# HKX Pi Workflows

[English](./README.md) | [中文](./README.zh-CN.md)

A pi-native workflow pack adapted from HKX / Everything Claude Code ideas.

It provides a compact core set of:

- **agents** — portable pi-subagents definitions (`hkx.<name>`)
- **commands** — operator-facing slash prompts (`commands/`; declared as `pi.prompts`)
- **skills** — workflow and language guidance
- **rules** — lightweight repo/session reminders (full install only)
- **extensions** — low-noise quality, gatekeeping, and TUI appearance helpers
- **managed Hookify guard** — a global PowerShell parse-floor rule installed by the full operator path
- **external extension configs** — managed overlays (e.g. `pi-permission-system`, `pi-lsp` routes, `pi-unipi-notify`; full install only)
- **global agent settings** — `configs/agent-settings.json` → merge into `~/.pi/agent/settings.json` (full install only; does not force a theme)
- **managed keybindings** — `configs/keybindings.json` → merge managed actions into `~/.pi/agent/keybindings.json` (full install only; preserves unrelated bindings)
- **global context files** — install sources for `~/.pi/agent/AGENTS.md` and `~/.pi/agent/APPEND_SYSTEM.md` (full install only)

This package is intentionally small. It focuses on a useful core workflow layer for pi, not a giant catalog of framework- or domain-specific packs.

## Quick Start

There are **two install paths**. Choose based on how complete you need the operator setup to be.

### Path A — Official Pi Package (core runtime)

Install as a normal pi package from git (or a local checkout):

```bash
# recommended: pin a ref when you care about stability
pi install git:git@github.com:Hkxtor/hkx-pi-workflows
# also accepted:
pi install git:github.com/Hkxtor/hkx-pi-workflows
pi install https://github.com/Hkxtor/hkx-pi-workflows
```

This writes the package into `~/.pi/agent/settings.json` `packages` and loads **official package resources** from `package.json`:

| Manifest | What loads |
| --- | --- |
| `pi.extensions` | `extensions/*.ts` |
| `pi.skills` | `skills/` |
| `pi.prompts` | `commands/` (slash prompt templates) |
| `pi-subagents.agents` | `agents/` as package agents (`hkx.<name>`) |

**Prerequisite for agents:** `pi-subagents` must already be installed (for example `pi install npm:pi-subagents`). Skills/extensions/prompts load without it.

**Not loaded by Path A:** `rules/`, the managed global Hookify guard, `GLOBAL_AGENTS.md`, `APPEND_SYSTEM.md`, MCP merge, `configs/agent-settings.json`, `configs/keybindings.json`, pi-lsp and permission-system config overlays, and rpiv-advisor, pi-tool-display, pi-unipi-notify, and magic-context config overlays. Use Path B for those.

Update later with:

```bash
pi update --extensions
# or reinstall a new ref
pi install git:git@github.com:Hkxtor/hkx-pi-workflows@main
```

### Path B — Full operator install (`install-global`)

From a clone of this repo:

```bash
npm run install-global
```

This is the **complete** operator path. It syncs surfaces into `~/.pi/agent/`, deep-merges managed settings, merges managed keybindings, runs `pi update --extensions` for packages listed in `configs/agent-settings.json`, and installs the managed global Hookify guard, managed pi-lsp and extension config overlays, rpiv-advisor / pi-tool-display / pi-unipi-notify config seeds, plus the magic-context authoritative overlay.

Use Path B when you want rules, MCP defaults, global AGENTS/APPEND_SYSTEM, managed keybindings, and managed dependency packages — not only the package-native resources. In an already-open Pi session, run `/reload` after installation so the new keybindings take effect.

The managed Hookify guard is copied globally and updated without resetting its `enabled` flag. This fixes rule availability and drift; it does not reorder extension handlers, so a previously loaded `pi-permission-system` handler may still show its prompt before Hookify blocks the same call.

`pi-lsp` configures routes only; it does not download language-server binaries. Install the configured `biome`, `ty`, `ruff`, `rust-analyzer`, and `gopls` commands separately and expose them on `PATH` as needed.

On Windows, `PATH` alone is not enough for an npm-installed server. pi-lsp resolves `command[0]` by trying the extensionless name first, and npm's extensionless shim is a `#!/bin/sh` script Windows cannot execute (`spawn … ENOENT`); Node additionally refuses a `.cmd` shim without `shell: true` (`EINVAL`). Point `command[0]` at the packaged `.exe` in the gitignored project file `<workspace>/.pi/pi-lsp.json` rather than in this repo's route map — see [docs/architecture.md](docs/architecture.md).

### Or load from the current checkout (dev / try)

```bash
pi -e .
```

Or, in `.pi/settings.json` at the package root:

```json
{
  "packages": ["."]
}
```

Local package discovery still follows `package.json` (`pi` + `pi-subagents`). Overlays still require Path B.

## Dual-path comparison

| Surface | Path A (`pi install`) | Path B (`npm run install-global`) |
| --- | --- | --- |
| extensions | yes (from package) | yes → `~/.pi/agent/extensions/` |
| skills | yes (from package) | yes → `~/.pi/agent/skills/` |
| commands / prompts | yes (`pi.prompts` → `commands/`) | yes → `commands/` **and** `prompts/` |
| agents | yes (via `pi-subagents` package discovery) | yes → `~/.pi/agent/agents/hkx/` |
| rules | no | yes → `~/.pi/agent/rules/` |
| managed global Hookify guard | no | yes → `~/.pi/agent/hookify/` (refresh content, preserve `enabled`, backup changes) |
| agent settings merge | no | yes (packages + portable defaults; does **not** set `theme`) |
| managed keybindings merge | no | yes → `~/.pi/agent/keybindings.json` (managed actions replace their prior values; unrelated actions are preserved) |
| managed `packages` update | no (only this package entry) | yes (`pi update --extensions`) |
| pi-lsp route config | no | yes → `~/.pi/agent/pi-lsp.json` |
| permission config overlay | no | yes |
| rpiv-advisor config seed | no | yes (if missing) |
| pi-tool-display config seed | no | yes (if missing) |
| pi-unipi-notify config seed | no | yes (if missing; copied `0600`) |
| magic-context config overlay | no | yes (authoritative; backup previous; seeds `historian` when absent, keeps operator value) |
| GLOBAL_AGENTS / APPEND_SYSTEM | no | yes |
| MCP defaults / templates | no | yes |

## What Path B installs

| Surface | Target |
| --- | --- |
| agents | `~/.pi/agent/agents/hkx/*.md` |
| commands | `~/.pi/agent/commands/` and `~/.pi/agent/prompts/` |
| skills | `~/.pi/agent/skills/` |
| rules | `~/.pi/agent/rules/` |
| managed Hookify guard | `configs/hkx-hookify/hookify.block-unparseable-powershell-control-flow.md` → `~/.pi/agent/hookify/` (package-managed content; preserves operator `enabled`; backs up changed destination; never removes unrelated rules) |
| extensions | `~/.pi/agent/extensions/` |
| agent settings | `configs/agent-settings.json` → deep-merge into `~/.pi/agent/settings.json` (`packages`, portable defaults; preserves machine-local keys; does **not** set `theme`; on Windows installs also seeds PowerShell 7 `shellPath` and a pi-native `defaultTools` list — each **only if missing**). Separately, per-agent `subagents.agentOverrides` tool lists are derived from the installed hkx agents on every platform (package-owned, not seed-if-missing): existing `hkx.*` entries are refreshed, new ones are created only on Windows, and retired `hkx.*` entries are pruned — including their `agentOverridesByProvider.<provider>` model pins) |
| keybindings | `configs/keybindings.json` → merge into `~/.pi/agent/keybindings.json` (11 managed actions; preserves unrelated operator actions; keeps `Ctrl+Shift+G` unclaimed for operator extensions) |
| pi packages | after settings merge: `pi update --extensions` |
| pi-lsp route config | after package update: `configs/pi-lsp/pi-lsp.json` → `~/.pi/agent/pi-lsp.json` (managed TypeScript/JavaScript, Python, Rust, and Go routes) |
| permission config overlay | after package update: `configs/pi-permission-system/config.json` → `~/.pi/agent/extensions/pi-permission-system/config.json` (creates the extension dir if missing; on Windows the overlay is copied rather than symlinked and seeded with `shellTools.powershell` so the permission system gates the Windows shell tool through the `bash:` rule stack, per-tool **only if missing**) |
| rpiv-advisor config seed | after package update: `configs/rpiv-advisor/advisor.json` → `~/.config/rpiv-advisor/advisor.json` **only if missing** (never overwrites `/advisor` picks; no versioned `modelKey`) |
| pi-tool-display config seed | after package update: `configs/pi-tool-display/config.json` → `~/.pi/agent/extensions/pi-tool-display/config.json` **only if missing** (the `/tool-display` settings UI rewrites it at runtime) |
| pi-unipi-notify config seed | after package update: `configs/pi-unipi-notify/config.json` → `~/.unipi/config/notify/config.json` **only if missing** (the `/unipi:notify-settings` overlay and `/unipi:notify-event` rewrite it at runtime; copied rather than symlinked and seeded `0600` because gotify/telegram credentials land there). Native desktop notifications only: three lifecycle events on (`agent_settled`, `ask_user_prompt`, `permission_request`), `agent_end` explicitly off, the other five plus gotify/telegram/recap off, and unanswered-prompt re-notification explicitly off; `ntfy` lives in its own `ntfy.json` |
| pi-goal config seed | after package update: `configs/pi-goal/pi-goal.json` → `~/.pi/agent/pi-goal.json` **only if missing** (the `/goal` settings UI rewrites it at runtime). Pins `rpc.enabled: false` (managed-run RPC has no authentication layer) and the documented `continuationLimits` defaults (`automaticTurns: 25`, `noProgressTurns: 3`), so an upstream default flip cannot silently widen automatic work |
| magic-context config overlay | after package update: `configs/magic-context/magic-context.jsonc` → `${XDG_CONFIG_HOME}/cortexkit/magic-context.jsonc` (or `~/.config/cortexkit/...`). Authoritative managed overlay: written on every install (never symlinked); previous destination is backed up before the write, and `historian` is seed-if-missing (template default when the destination lacks it, operator value preserved when present). Magic Context owns compaction; pi native `compaction` is disabled in `configs/agent-settings.json`; managed `execute_threshold_tokens` (absolute-token historian trigger); pinned gates `fail_closed_blocking: true` (loud inoperability error, never silent degrade) and `allow_home_project: true`; deprecated `protected_tags`/`smart_drops` keys stay absent (content-aware reclaim is always on upstream) |
| pi-plan-mode config seed | after package update: `configs/pi-plan-mode/config.json` → `~/.pi/agent/pi-plan-mode.json` (missing managed keys only; the `/plan` settings UI rewrites the file at runtime, so the operator file stays the base and only absent `defaultPlanTools`/`safeSubcommands` are appended). An explicit `defaultPlanTools` list is load-bearing: Plan mode's automatic policy admits only tools whose `sourceInfo.source` is `builtin`, so a display extension that re-registers built-in names (`pi-tool-display` `registerToolOverrides`) empties the automatic allowlist and Plan mode blocks `read`/`bash`/`grep`/`find`/`ls`. `safeSubcommands` cannot rescue redirects (`2>/dev/null`), command substitution, or bare globs — quote globs instead |
| global AGENTS | `GLOBAL_AGENTS.md` → `~/.pi/agent/AGENTS.md` |
| append system | `APPEND_SYSTEM.md` → `~/.pi/agent/APPEND_SYSTEM.md` |
| MCP defaults | `.mcp.json` → merge into `~/.pi/agent/mcp.json` |
| MCP templates/catalog | `mcp-configs/` → `~/.pi/agent/hkx-pi-workflows/mcp-configs/` |
| MCP profile helper | `scripts/apply-mcp-profile.mjs` → `~/.pi/agent/hkx-pi-workflows/scripts/` |

## MCP defaults and optional profiles

Pi 0.99.1 includes MCP support; Path B uses it without `pi-mcp-adapter`.
It merges the checked-in `.mcp.json` additively into Pi's global
`~/.pi/agent/mcp.json`. The sole default server is the public HTTP `context7`
endpoint with `exposure: "direct"`. Native MCP connects at session startup;
it does not honor the adapter's `lifecycle: "lazy"`. Other servers stay
opt-in via trusted project `.pi/mcp.json` or `npm run mcp:apply-profile`.
The native default exposure for additional servers is `codemode`, keeping
large tool lists out of the model's direct tool declarations.

The installer migrates only the exact old package-owned stdio Context7
transport and the known package HTTP Context7 adapter defaults to native
fields, preserving operator headers and explicit exposure/disable choices.
Custom servers and credentials in `~/.pi/agent/mcp.json` are preserved, not
silently translated. Review adapter-only fields such as `directTools`,
`lifecycle`, `protocolVersion`, and `disabled` on other entries; use native
`exposure` and `enabled: false` where needed. Adapter-specific config files
(such as `mcp-adapter.json` and project `.mcp.json`) are **not** automatically
imported by native Pi. Copy only the servers you need into Pi's global
`mcp.json` or a trusted project's `.pi/mcp.json`, then run `pi mcp list` and
`/reload`. Path A does not install these defaults or remove an existing
adapter; if an adapter is still declared by a project or another settings
source, remove that declaration separately. The additive merge never removes
unrelated servers; use `/mcp` to disable legacy entries if desired.

Shrimp Task Manager is deliberately not a default server because its persistent
data directory is machine-owned. Apply it explicitly after selecting a
directory:

```bash
export MCP_DATA_DIR="$HOME/.local/share/mcp-shrimp"
npm run mcp:apply-profile -- task-management
```

The profile resolves `MCP_DATA_DIR` before writing and refuses to write when it
is unset. Reload Pi after applying MCP configuration changes.

## Appearance suite (TUI)

This package no longer ships custom brand themes. Operators keep the pi default theme (or any theme chosen in `/settings`).

| Piece | What you get | Default | Disable |
| --- | --- | --- | --- |
| Startup header | HKX custom header (logo + keybinding hints) | on | `HKX_CUSTOM_HEADER=off` or `/hkx-custom-header` |
| Working indicator | accent braille spinner | on | `HKX_WORKING_INDICATOR=off` or `/hkx-working-indicator` |

**Path A and Path B:** both appearance extensions load with the package (no extra packages are managed for TUI chrome). Footer uses pi's native statusline. Does **not** force a theme.

Does **not** ship custom themes, third-party footer extensions, or OMP powerline / welcome dual-column intro.

## Rules layer (`hkx-rules`)

This is the one extension that makes `rules/` do something. Pi itself never reads `~/.pi/agent/rules/`; without this extension those files are inert text on disk.

| Behavior | Detail |
| --- | --- |
| Always-on rules (8) | Injected as a system-prompt section at the start of every run |
| Gated by path (6) | 4 language packs (`**/*.py`, `**/*.ts`, …) plus 2 web rules: `hkx-web-design-quality` on component/markup/style files (`**/*.{tsx,jsx,vue,svelte,astro}`, `**/*.{css,scss,sass,less,html,htm}`), and `hkx-web-performance` on those **plus** bundler configs (`**/{tailwind,vite,next,postcss,astro,svelte,nuxt}.config.*`) — a `vite.config.ts` carries bundle budgets but is not a design surface, so it activates the performance rule only |
| Gated by edit (3 edit guardrails) | Activated only when the edited text matches the rule's `condition` inside its `scope` |
| Cost | **~2,515 tokens** per session for the always-on section (8 rules); a promotion adds its own body once (~273 tokens for the Python pack + its guardrail, ~888 for both web rules) |
| Inspect | `/hkx-rules` — switch state, counts, token estimate, per-rule cost, what this session activated |
| Disable | `HKX_RULES=off` (suppresses injection **and** promotion; never writes files) |

A promotion arrives as a **message**, not a prompt rewrite. Measured: the follow-up request produced by `turn_end → { continue: true }` does not re-enter `before_agent_start`, and the system prompt is byte-identical before and after a promotion — so the prompt cache survives. Each rule activates at most once per session.

**Path A installs the extension but not `rules/`.** With no rules directory, the extension loads nothing and stays silent (an empty section is fine; a warning would be noise for a legitimate state). Path B installs both.

## Common Workflows

### Review a diff or PR

- `/orch-review` — parallel quality, language, and security review
- `/santa-loop` — two independent adversaries until they converge
- `/security-scan`

### Implement a feature or fix a defect

- `/orch-add-feature`, `/orch-change-feature`, `/orch-fix-defect`, `/orch-refine-code`, `/orch-build-mvp`
- `/build-fix` for a broken build

Repeatable multi-agent sequences are pi-subagents **workflow scripts** (`workflow: true` or a script path). This package ships the agents and the gated orchestration skills; the sequence itself lives in the orch skills and commands, not in packaged chain files.

### Instinct evolve (knowledge drafts)

Cluster cross-session **instincts** into skill/command/agent drafts (Linux + Windows Node CLI):

- `/instinct-status` — list project/global instincts
- `/instinct-from-om` — import legacy OM session JSONL reflections → **pending** instincts
- `/instinct-accept` — pending → personal (human review gate)
- `/instinct-export` / `/instinct-import` — portable bundles (+ optional ECC tree import)
- `/instinct-promote` — cross-project → global promotion (explicit `--apply`)
- `/evolve` — analyze clusters; optional `--generate` drafts under data root `evolved/`
- `/publish-draft` — preview/publish drafts into `~/.pi/agent` (requires `--apply`)
- `/instinct-decay` — weekly confidence decay (preview default; `--apply` writes)
- `/instinct-prune` — delete expired **pending** instincts (TTL 30d; preview default; `--apply` deletes)
- `/instinct-projects` — list known projects + instinct counts
- `/prp-commit` / `/prp-pr` — natural-language commit targeting + template-aware GitHub PR
- `/multi-workflow` — ECC `multi-*` router → existing commands / orch skills / `workflow` (no external ccg-workflow)
- `/unified-memory` — memory vault on `hkx-homunculus` (`memory recall|save|handoff|promote-instinct|import-ecc|validate`; skill `unified-memory`)
- `/hookify` / `list` / `configure` / `help` — operator behavior guardrails (pattern rules + `hkx-hookify` extension; skill `hookify-rules`)
- skill: `instinct-evolve`
- CLI: `node scripts/instinct/cli.mjs` (or `npm run instinct -- …`)

Data roots: Linux `~/.local/share/hkx-homunculus`, Windows `%LOCALAPPDATA%\hkx-homunculus`.
Drafts are never auto-installed into package `skills/`. Plan: `docs/instinct-evolve-plan.md`.

### Use a specialist agent directly

Representative agents:

- `hkx.code-reviewer`
- `hkx.security-reviewer`
- `hkx.typescript-reviewer`
- `hkx.python-reviewer`
- `hkx.go-reviewer`
- `hkx.rust-reviewer`
- `hkx.tdd-guide`
- `hkx.build-error-resolver`

```ts
subagent({
  agent: "hkx.code-reviewer",
  task: "Review the current local diff. Do not modify files.",
  context: "fresh",
  async: true
})
```

## Tooling Assumptions

These agents are tuned for:

- **pi-fff**: `fffind`, `ffgrep`, `fff-multi-grep`
- **pi-lsp**: `lsp_diagnostics`, `lsp_fix` (with routes from `pi-lsp.json`)
- core file and shell tools: `read`, `edit`, `write`, `ls`, `bash`

Every agent that declares one of those extension tools loads its provider explicitly through
`subagentOnlyExtensions` (for example `npm:@ff-labs/pi-fff, npm:@narumitw/pi-lsp`). Foreground
subagent children never inherit the parent's ambient extensions, so declaring the tool without
loading the provider fails the whole run. `npm run install-global` installs those packages;
otherwise `pi install npm:@ff-labs/pi-fff` (and the same for `npm:@narumitw/pi-lsp`,
`npm:pi-web-access`, `npm:@juicesharp/rpiv-todo`) makes them resolvable.

In short: search with pi-fff, inspect with targeted reads and pi-lsp diagnostics, mutate narrowly.

## Context File Split

- `AGENTS.md` — repository-specific maintenance rules for this package
- `GLOBAL_AGENTS.md` — generic global development handbook installed to `~/.pi/agent/AGENTS.md`
- `APPEND_SYSTEM.md` — short system-level tool-discipline append

## Scripts

### Day-to-day package scripts

| Script | Purpose |
| --- | --- |
| `npm run install-global` | Full operator install into `~/.pi/agent/` (Path B) |
| `npm run validate` | Validate package surfaces, frontmatter, dual-path manifest, and MCP catalog invariants |
| `npm test` | Run versioned smoke suites under `scripts/tests/` (merge + env-resolver) |
| `npm run mcp:apply-profile` | Apply MCP template profiles |

### Maintenance-only helpers

These are **not** part of the normal install/runtime path and are not exposed as npm scripts.

| Helper | Purpose |
| --- | --- |
| `node scripts/convert-agents-to-pi.mjs` | Bulk-import older agent definitions into the current pi-subagents format. Prefer writing new agents as pi-native from the start. |
| `node scripts/shell-command-preflight.mjs --command "<cmd>"` | Check whether a shell command resolves in `tree-sitter-bash` before running it. Exit `0` clean, `2` unresolved, `1` usage/parser-setup error. An unresolved parse makes pi-permission-system floor the whole command to an `<unparsed-bash-subtree>` prompt, so this explains and prevents an unexpected ask. |

## Validation

```bash
npm run validate
npm test
```

`npm test` runs the versioned smoke suite in `scripts/tests/` (MCP merge contract + env-var resolver / placeholder / args-url guards). Local scratch under `scripts/_smoke/` is gitignored and is not part of the package gate.

## Design Principles

- portable pi-native agents
- compact, reusable workflow surfaces
- read-only reviewers and scoped writer agents
- additive MCP configuration instead of heavy installer logic
- optional packs stay out of the core package

## Related Docs

- `README.zh-CN.md` — Chinese operator homepage (same dual-path install model)
- `docs/README.md` — documentation index and routing guide
- `docs/architecture.md` — package layering and surface boundaries
- `docs/conversion-map.md` — current package surface map
- `docs/skill-routing.md` — primary skill choice when families overlap
- `docs/language-hooks.md` — how language rules and runtime extensions divide responsibility
- `docs/classifier-models.md` — classifier / decision model wiring and `codemode` usage
- `AGENTS.md` — repository maintenance rules
- `GLOBAL_AGENTS.md` — global development handbook source
- `APPEND_SYSTEM.md` — global system-level tool discipline source
