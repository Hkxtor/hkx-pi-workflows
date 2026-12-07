# HKX Pi Workflows Architecture

This document explains how the package is structured today and where each kind of workflow logic belongs.

Use it when deciding:

- where a new capability should live
- whether something should be a command, skill, rule, agent, or extension
- how the global context files relate to repository-local guidance

## One-line model

`hkx-pi-workflows` is a layered pi workflow pack:

- **commands** expose operator-facing entry points
- **skills** provide reusable guidance
- **rules** provide lightweight reminders
- **agents** provide executable specialists
- **extensions** enforce or surface runtime behavior (including TUI appearance hooks)
- **global context files** shape the default agent behavior outside this repo

## Surface Map

| Surface | Primary job | Typical consumer | Should it mutate files? |
| --- | --- | --- | --- |
| `commands/` | give operators a named workflow entry point | human user | indirectly, via the workflow it describes |
| `skills/` | provide reusable guidance and decision frameworks | model / agent | no |
| `rules/` | provide short reminders and guardrails | model / agent (via `hkx-rules`) | no |
| `agents/` | execute a narrow specialist role | pi-subagents | some yes, some no |
| `extensions/` | runtime hooks, notifications, gatekeeping, or TUI chrome | pi runtime | should stay narrow and explicit |
| `GLOBAL_AGENTS.md` | generic global dev handbook | global pi sessions | no |
| `APPEND_SYSTEM.md` | short system-level tool discipline | global pi sessions | no |
| root `AGENTS.md` | repository maintenance rules for this package | work inside this repo | no |

## Layer Responsibilities

### 1. Commands: operator entry points

Commands are the top-level entry points a user chooses intentionally.

Use a command when you want:

- a named workflow a human can invoke directly
- a stable runbook for a repeated task
- a compact operator-facing description of what to do next

Examples:

- `review-pr`
- `build-fix`
- `update-docs`
- `quality-gate`

A command should **not** become a giant knowledge base. If the content is reusable beyond one command, move the detailed reasoning into a skill and keep the command as the entry wrapper.

### 2. Skills: reusable guidance

Skills are the broadest reusable knowledge layer.

Use a skill when you need:

- a reusable workflow pattern
- language- or domain-guidance that many tasks may reference
- decision support without forcing a specific executable role

Examples:

- `tdd-workflow`
- `typescript-workflow`
- `search-first`
- `verification-loop`

A skill should explain **how to think and work**, not define a specific runtime persona.

### 3. Rules: short reminders

Rules are the smallest and lightest layer.

Use a rule when you need:

- a short reminder
- a narrow safety or style constraint
- lightweight reinforcement that should stay low-noise

Examples:

- `hkx-ts-no-console-log`
- `hkx-rust-no-unwrap`
- `hkx-common-security`

**Pi does not read `~/.pi/agent/rules/` on its own.** The `hkx-rules` extension is what makes this layer real: it parses each file's frontmatter (CRLF-tolerant) and injects the body into the system prompt. Rules therefore come in three classes:

| Class | Frontmatter | When it reaches the model |
| --- | --- | --- |
| Always-on (8) | `description` only | Start of every run, one prompt section |
| Gated by path (6) | `globs: ["**/*.py", …]` | First time the session touches a matching file |
| Gated by edit (3) | `condition` + `scope` | Only when the edit's target path is in `scope` **and** the written text matches `condition` |

The two web rules show why `globs` can differ inside one family: both fire on component/markup/style files, but only `hkx-web-performance` also fires on `**/{tailwind,vite,next,postcss,astro,svelte,nuxt}.config.*`. A bundler config holds bundle budgets and chunking, so performance guidance belongs there; it is not a design surface, so design-quality guidance would be noise.

The split is a cost decision, not a taxonomy exercise: the 8 always-on rules cost ~2,515 tokens in every session, while the 9 gated rules cost nothing until they fire. `hkx-web-performance` and `hkx-web-design-quality` were always-on until their bodies were measured at 523 + 329 tokens — for guidance that only matters on web files, that is 852 tokens of every session's budget spent on nothing.

Gated rules are delivered once, as a message, and never rewrite the prompt — so activation costs its own body and leaves the prompt cache intact. Because the layer is advisory, a rule still cannot enforce anything: if the constraint must be impossible to violate, it belongs in an extension (`hkx-gateguard.ts`, `hkx-hookify.ts`) instead.

If a file grows into a long tutorial or multi-step framework, it probably belongs in `skills/`, not `rules/`.

### 4. Agents: executable specialists

Agents are the role-based execution layer.

Use an agent when you need:

- a stable specialist persona
- a narrow tool budget and responsibility boundary
- a repeatable subagent target for orchestration

Current agent families:

- **investigation** — `code-explorer` (planning and design run in the main session; see `docs/skill-routing.md`)
- **review / analysis** — `code-reviewer`, `security-reviewer`, `pr-test-analyzer`, `silent-failure-hunter`, `agent-evaluator`
- **implementation / repair** — `tdd-guide`, `build-error-resolver`, `python-build-resolver`, `go-build-resolver`, `rust-build-resolver`, `refactor-cleaner`, `doc-updater`, `e2e-runner`
- **language reviewers** — `typescript-reviewer`, `python-reviewer`, `go-reviewer`, `rust-reviewer`

### 5. Orchestration: `orch-*` skills and workflow scripts

Multi-agent sequences have exactly one owner in this package: the `orch-*` skill family.
The engine (`orch-pipeline`) declares each operation's agent sequence once; the
operation skills add the gate policy around it.

| Layer | Owns |
| --- | --- |
| `orch-pipeline` | Which agents run, in what order, and the fan-out shape |
| operation skill (`orch-add-feature`, …) | Size classification, phase mask, first-move rule, GATE 1 / GATE 2 |

A gated run replays those steps **one at a time in the session**, inserting the gates
between phases.

Packaged chain files are retired: pi-subagents removed durable chain definitions
(`/chain`, `/run-chain`, `chainName`, and packaged `.chain.json` loading). When a sequence
must run unattended end to end, use a pi-subagents **workflow script**
(`subagent({ workflow: true })`, `runs.run`) or `/prompt-workflow` with `chain:` frontmatter
on prompt templates — not a chain file.

### 6. Extensions: runtime behavior

Extensions are the runtime hook layer.

Use an extension when the behavior must happen at runtime, for example:

- gating risky edits or commands
- surfacing low-noise quality notifications
- integrating with runtime events

Current extensions:

- `hkx-gateguard.ts` — destructive-command hard gate; matched Bash commands remain blocked while enabled
- `hkx-hookify.ts` — operator Hookify pattern rules (warn/block); loads project `.pi/hookify.*.local.md` plus global `~/.pi/agent/hookify/hookify.*.md`; Path B installs the package-managed PowerShell parse-floor guard from `configs/hkx-hookify/`; `HKX_HOOKIFY=off`; event `bash` is the shell surface (`bash` or `powershell` on win32)
- `hkx-language-quality.ts` — post-mutation validation notifications
- `hkx-subagent-supervisor-auto-reply.ts` — auto-replies to scoped permission/configured-output artifact asks so review runs do not detach
- `hkx-working-indicator.ts` — accent braille working spinner; `/hkx-working-indicator`, `HKX_WORKING_INDICATOR=off`
- `hkx-custom-header.ts` — custom startup header (logo + keybinding hints); `/hkx-custom-header`, `HKX_CUSTOM_HEADER=off`; adapted from amosblomqvist/pi-config

Header chrome is first-party via `extensions/hkx-custom-header.ts`; the footer uses pi's native statusline.

Out of scope for this package: custom brand themes, third-party footer extensions, OMP powerline presets, welcome dual-column gradient intro. Operators keep the pi default theme (or any theme they choose in `/settings`).

Extensions should stay explicit, local, and low-noise. They should not silently replace ordinary workflow logic that belongs in commands, skills, or agents.

### Managed Hookify rule overlay

Path B installs `configs/hkx-hookify/hookify.block-unparseable-powershell-control-flow.md` to `~/.pi/agent/hookify/`. The package owns the rule's matching behavior and message, while `/hookify-configure` owns its `enabled` flag. Reinstall refreshes managed content, preserves `enabled`, backs up a changed destination, never symlinks the runtime-editable file, and leaves unrelated global Hookify rules untouched. An existing symlink or malformed destination fails closed without modification. Path A cannot install this global overlay.

This fixes rule scope and version drift. It does not change extension handler order: if `pi-permission-system` loads before `hkx-hookify`, its interactive permission prompt can still appear before Hookify handles the same `tool_call`.

### External package config overlays

Some third-party Pi packages are installed outside this package, but their operator config is versioned here.

Current overlays:

- `pi-lsp`
  - source: `configs/pi-lsp/pi-lsp.json`
  - install target: `~/.pi/agent/pi-lsp.json`
  - install order: after `pi update --extensions`
  - install behavior: write/link the explicit primary-language route map, which replaces pi-lsp's upstream default catalog
  - operator escape hatch: pi-lsp also reads the trusted workspace's `.pi/pi-lsp.json`, which takes precedence over the installed user file. Use it for machine-specific `command[0]` values so this package's route map stays machine-independent. A custom config replaces the whole server map, so copy every route you want to keep.
  - Windows/npm servers: a server installed through npm must not be referenced by its bare name. `src/command.ts` in `@narumitw/pi-lsp` resolves `command[0]` by trying the extensionless name first and skips the executability check on win32, so npm's extensionless shim (a `#!/bin/sh` script) wins over the real `.cmd` and Windows fails it with `spawn … ENOENT`. Node separately refuses to spawn a `.cmd`/`.bat` shim without `shell: true` (`EINVAL`), so the `.cmd` name is not a fix either. Point `command[0]` at the packaged binary in the project file above — for biome that is `<npm prefix>/node_modules/@biomejs/biome/node_modules/@biomejs/cli-win32-x64/biome.exe`.
- `pi-permission-system`
  - source: `configs/pi-permission-system/config.json`
  - install target: `~/.pi/agent/extensions/pi-permission-system/config.json`
  - install order: after `pi update --extensions`
  - install behavior: create the extension dir when missing, then symlink (or copy on a cold install) the managed config; on win32 the overlay is copied — not symlinked — and seeded with `shellTools.powershell = { commandArgument: "command" }` per-tool only-if-missing, so the permission system gates the Windows `powershell` shell tool through the same enforcement stack as native `bash`
  - policy shape: the overlay owns only the gaps the other layers leave. `hkx-gateguard.ts` is the hard, non-bypassable gate for `rm`/`git reset --hard`/`git clean -f`/`git push --force`/`git checkout --`, so the config deliberately carries no `bash` rule for those — duplicating them only added asks that could be dismissed for a session while the hard gate stayed the real boundary. The config keeps `ask` on what gateguard cannot see: `mv`, `git restore`, and the PowerShell/cmd write cmdlets (`Remove-Item`, `Move-Item`, `Rename-Item`, `Clear-Content`, `Set-Content`, `Out-File`, `del`, `erase`, `rd`, `rmdir`, `ri`)
  - path gates are read/write symmetric by design (`path` is sugar for both directions), so the protected set is written once per intent: `.env` family, `~/.ssh/*`, and the credential files `auth.json`/`models.json`/`mcp.json` under `~/.pi/agent`, `~/.pi/profiles`, and `~/.codex`. A `~`-anchored pattern already matches every spelling the engine resolves (`~/x`, `$HOME/x`, `${HOME}/x`, and the absolute form), so a `$HOME/...` twin of the same rule is dead weight, as is a bare `x` next to a matching `x*`
  - outside-CWD access is directional: `external_directory_read: { "*": "allow" }` stops the prompt storm from read-only work (an `ask` on the read side re-asked on every `ls`/`rg`/`find` that happened to name a path outside the tree), while `external_directory_write` keeps `ask` with explicit allows for the agent workspace roots (`/root/workspace` in the Linux container, `D:/workspace` on the Windows host), `/tmp`, `/var/tmp`, `~/.pi`, `~/.npm`, `~/.cargo/registry`, `~/development`, and the Windows scratch roots `~/AppData/Local/Temp`, `~/AppData/Local/npm-cache`, `~/AppData/Roaming/npm/node_modules`. The Windows entries are deliberate: dropping them made `%TEMP%` probes prompt on every write while the same write to `/tmp` passed, an asymmetry that only ever cost Windows operators a dialog. They grant those three roots, not AppData generally — `~/AppData/Roaming/Microsoft/...` still asks, and `scripts/tests/subagent-artifact-auto-reply.mjs` pins both halves. The workspace-root entries are the same idea one level up: sibling project checkouts sit outside the session cwd but are still legitimate write targets, so the root is granted per platform (`/root/workspace`, `D:/workspace`) rather than left to ask. Each is inert on the other platform, and neither widens to the whole drive — `D:/other/...` still asks. `piInfrastructureReadPaths` is unnecessary once every external read is allowed
- `rpiv-advisor`
  - source: `configs/rpiv-advisor/advisor.json`
  - install target: `~/.config/rpiv-advisor/advisor.json` (or `$XDG_CONFIG_HOME/rpiv-advisor/advisor.json`)
  - install behavior: **seed if missing only** — never overwrite operator `/advisor` selections; template omits machine-local `modelKey`
- `pi-tool-display`
  - source: `configs/pi-tool-display/config.json`
  - install target: `~/.pi/agent/extensions/pi-tool-display/config.json`
  - install behavior: **seed if missing only** — the extension's `/tool-display` settings UI rewrites the file at runtime, so a symlink or overwrite would clobber operator choices
- `pi-unipi-notify` (@pi-unipi/notify)
  - source: `configs/pi-unipi-notify/config.json`
  - install target: `~/.unipi/config/notify/config.json` (the path `@pi-unipi/core` resolves from `NOTIFY_DIRS.CONFIG`)
  - install behavior: **seed if missing only** — the extension's `/unipi:notify-settings` overlay and `/unipi:notify-event` command rewrite the file at runtime, so a symlink or overwrite would clobber operator choices. The seed is copied (never symlinked) with mode `0600`, because gotify/telegram credentials land in that file once those platforms are enabled
  - pinned intent: native desktop notifications only — `defaultPlatforms: ["native"]`, `native.suppressWhenFocused: true`, three enabled events (`agent_settled`, `ask_user_prompt`, `permission_request`) with `agent_end` explicitly off (turn-end completion noise stays silent), the remaining five events plus gotify/telegram/recap explicitly off, and `renotify` explicitly disabled (`intervalMs: 120000`, `maxRepeats: 3`). All nine upstream event keys and the full re-notification block are pinned because `loadConfig()` merges the file over the upstream defaults, so an omitted value inherits upstream behavior (three event defaults and re-notification default to on). `ntfy` is not part of this schema: it lives in the separate `~/.unipi/config/notify/ntfy.json` and stays off unless the operator configures it
- `pi-goal` (@narumitw/pi-goal)
  - source: `configs/pi-goal/pi-goal.json`
  - install target: `~/.pi/agent/pi-goal.json`
  - install behavior: **seed if missing only** — the extension's `/goal` settings UI rewrites the file at runtime, so a symlink or overwrite would clobber operator choices
  - pinned intent: managed-run RPC explicitly off (`rpc.enabled: false`, the RPC has no authentication layer) and the documented `continuationLimits` defaults (`automaticTurns: 25`, `noProgressTurns: 3`), so an upstream default flip cannot silently widen automatic work
- `magic-context` (@cortexkit/pi-magic-context)
  - source: `configs/magic-context/magic-context.jsonc`
  - install target: `${XDG_CONFIG_HOME}/cortexkit/magic-context.jsonc` (or `~/.config/cortexkit/magic-context.jsonc`)
  - install behavior: **authoritative managed overlay** — rewritten on every install (never symlinked, so plugin/runtime edits cannot mutate the checkout); the previous destination is backed up to a timestamped `.bak.*` sibling before the write, so operator-edited values stay recoverable. The seed key (`historian`) is the one exception: `scripts/install.mjs` writes the template default only when the destination lacks the key, so a cold install gets a configured historian while an existing operator pick is carried over verbatim instead of being overwritten. An unreadable or non-object destination fails closed and is left untouched
  - compaction ownership: Magic Context owns compaction; pi native `compaction` is disabled (`enabled: false`) in `configs/agent-settings.json`. The two halves are validated together in `scripts/validate.mjs` so an install cannot ship a configuration that double-runs or double-disables compaction
  - pinned gates: `fail_closed_blocking: true` (Magic Context blocks the primary-session prompt with a loud recovery error when it cannot operate, instead of silently degrading to native compaction) and `allow_home_project: true` (home sessions get their own project identity). Deprecated upstream keys stay absent: `protected_tags` (ignored; use `protected_tokens` if a token floor is needed — omitted so the default derives from the usable soft cap) and `smart_drops` (ignored since v0.49.x; content-aware supersession reclaim is always on)
- `pi-plan-mode` (@narumitw/pi-plan-mode)
  - source: `configs/pi-plan-mode/config.json`
  - install target: `~/.pi/agent/pi-plan-mode.json`
  - install behavior: **missing-managed-keys only** — the `/plan` settings UI rewrites the file at runtime, so the operator file is the base: its keys, order, and values are kept, and only an absent `defaultPlanTools` / `safeSubcommands` is appended. A fully-seeded file is not rewritten; an unreadable or non-object destination fails closed and is left untouched
  - why the seed exists: Pi tool registration is a name-keyed Map, so an extension re-registering a built-in name replaces it and rewrites `sourceInfo.source` from `builtin` to its own package. Plan mode's automatic policy admits only `builtin`-sourced tools (`defaultPlanModeToolNames` → `isBuiltinTool`), so a display-only extension such as `pi-tool-display` (`registerToolOverrides`) empties the automatic allowlist and Plan mode blocks `read`/`bash`/`grep`/`find`/`ls`. An explicit `defaultPlanTools` list takes the `unique(configuredNames)` branch and bypasses that filter
  - `safeSubcommands` limits: it cannot rescue constructs Plan mode rejects before the per-command policy runs — redirects (`2>/dev/null`, `>`), command substitution, and bare glob metacharacters (`*`, `?`, `[`, `{`) fail in `splitShellSegments`/`hasShellExpansion` (quote globs instead). `cd` is not in `READ_ONLY_COMMANDS`, so it needs a literal prefix; it is deliberately not seeded because that would pin an absolute machine path
  - operator-owned keys are never seeded: `thinkingLevel`, `toggleShortcut`, `defaultPlanExportPath`, `implementationPlanRetention`, `defaultImplementationModel`, `defaultImplementationThinkingLevel`

This package manages the **config**, not the third-party extension packages themselves.

### Global agent settings

Portable global pi settings are versioned here and deep-merged on install:

- source: `configs/agent-settings.json`
- install target: deep-merge into `~/.pi/agent/settings.json`
- managed keys: `packages` (authoritative list), plus portable defaults such as `compaction`, `codemode` (`mode: "on"`, so large tool sets stay deferred behind the codemode tool), `rewind` (`silentCheckpoints: true` — pi-rewind-hook's entry point is the session tree and branching via `/fork`, so checkpoint footer/status notifications stay off), and `subagents.agentOverridesByProvider.meme` (per-role model/thinking tiering for the `hkx.*` fleet — recon, mechanical writer, docs, and review tiers; provider-scoped so a non-`meme` parent session keeps inheriting its own model plus each agent's frontmatter `thinking`, and a `meme` registry missing a pinned model fails that launch loudly instead of downgrading silently). Does **not** set operator theme. When `@cortexkit/pi-magic-context` is in `packages`, Magic Context owns compaction and pi native `compaction.enabled` is `false`; the complementary ownership is validated in `scripts/validate.mjs`
- not managed here: machine-local keys (`shellPath`, `defaultProvider`, `defaultModel`, `defaultThinkingLevel`, `lastChangelogVersion`, …)
- Windows-only defaults: on a `win32` install, `mergeAgentSettings` seeds PowerShell 7 (`shellPath`) and a pi-native `defaultTools` list — each **only if missing**; these machine-local defaults are generated by the OS-aware install path, never versioned in `agent-settings.json`
- package-owned subagent tool overrides: per-agent `subagents.agentOverrides` tool lists are derived by scanning the installed hkx agents (`~/.pi/agent/agents/hkx`) on **every** platform, because a stale `tools` list is a hard failure (pi-subagents treats it as a strict allowlist for the child). An existing `hkx.*` entry is refreshed to the frontmatter list on every install, a new one is created only on `win32` where the `bash` → `powershell` swap makes it load-bearing, and a `hkx.*` entry whose agent definition is gone is pruned — from the flat map and from every `agentOverridesByProvider.<provider>` map, with an emptied provider map dropped rather than left as `{}`. Provider maps carry model/thinking pins and are never written by the installer (a tool list is not provider-specific); non-`hkx.` keys and malformed provider maps are left untouched, and a missing/empty agent dir prunes nothing. Override keys are the pi-subagents runtime names (`hkx.<name>`, not bare `<name>`), with no hard-coded role names
- after merge: `pi update --extensions` installs/updates packages declared in settings

### Global keybindings

Portable editor bindings are a Path B managed overlay:

- source: `configs/keybindings.json`
- install target: merge into `~/.pi/agent/keybindings.json`
- managed actions: package values replace prior values for those actions
- operator actions absent from the source are preserved
- invalid source or destination JSON is refused rather than overwritten
- `tui.altScreen.searchPrevious` keeps `Shift+Enter` and leaves `Ctrl+Shift+G` unclaimed (free for operator extensions)

## Context Layering

There are three different context layers on purpose.

### Global development layer

- source file: `GLOBAL_AGENTS.md`
- installed target: `~/.pi/agent/AGENTS.md`

This is the generic development handbook for pi sessions in general.

### Global system append layer

- source file: `APPEND_SYSTEM.md`
- installed target: `~/.pi/agent/APPEND_SYSTEM.md`

This should stay short and system-level: tool preference, tool discipline, and similar high-priority behavior.

### Repository maintenance layer

- source file: root `AGENTS.md`

This is **only** for maintaining this package itself.

## Discovery and Install Model

### In-repo layout

The repository is the source of truth for all package surfaces:

- `agents/`
- `commands/` (slash prompt templates; mapped as `pi.prompts`)
- `skills/`
- `rules/`
- `extensions/`
- `configs/` (external package config overlays + global `agent-settings.json` / `keybindings.json`)
- `GLOBAL_AGENTS.md`
- `APPEND_SYSTEM.md`
- `.mcp.json` and `mcp-configs/`
- `package.json` dual-path manifest (`pi` + `pi-subagents`)

### Dual install paths

This package supports two complementary install modes:

| Path | Entry | What it does |
| --- | --- | --- |
| **A — Official Pi Package** | `pi install git:git@github.com:Hkxtor/hkx-pi-workflows` (or HTTPS / local path) | Registers the package in settings and loads **native package resources** only |
| **B — Full operator install** | `npm run install-global` from a checkout | Syncs every surface into `~/.pi/agent/`, including overlays pi package install cannot express |

#### Path A — package-native resources

Declared in `package.json`:

```json
{
  "pi": {
    "extensions": ["./extensions/..."],
    "skills": ["./skills"],
    "prompts": ["./commands"]
  },
  "pi-subagents": {
    "agents": ["./agents"]
  }
}
```

- Pi loads `extensions` / `skills` / `prompts` from the `pi` block.
- `pi-subagents` discovers package agents from installed package roots via `pi-subagents` or `pi.subagents` (this package uses the top-level `pi-subagents` key).
- Agents require **pi-subagents** to already be installed.
- Path A does **not** install rules, GLOBAL_AGENTS, APPEND_SYSTEM, MCP merges, agent-settings/keybindings overlays, or pi-lsp / permission / tool-display / notify / magic-context config overlays.
- Path A *does* load `extensions/hkx-rules.ts`, which then finds no `~/.pi/agent/rules/` and silently injects nothing. Rules become live only under Path B.

#### Path B — global operator layout

`npm run install-global` installs or syncs surfaces into `~/.pi/agent/`.

Important mappings:

- `agents/*.md` → `~/.pi/agent/agents/hkx/*.md`
- `commands/*.md` → `~/.pi/agent/commands/` **and** `~/.pi/agent/prompts/`
- `configs/agent-settings.json` → deep-merge into `~/.pi/agent/settings.json`
- `configs/keybindings.json` → merge managed actions into `~/.pi/agent/keybindings.json` while preserving unrelated actions
- then: `pi update --extensions` for packages listed in settings
- then: `configs/pi-lsp/pi-lsp.json` → `~/.pi/agent/pi-lsp.json`
- then: `configs/pi-permission-system/config.json` → `~/.pi/agent/extensions/pi-permission-system/config.json` (creates dir if missing; on win32 the overlay is copied — not symlinked — and seeded with `shellTools.powershell = { commandArgument: "command" }` per-tool only-if-missing, so the permission system gates the Windows `powershell` shell tool through the same stack as native `bash`)
- then: `configs/rpiv-advisor/advisor.json` → seed `~/.config/rpiv-advisor/advisor.json` if missing (never overwrite)
- then: `configs/pi-tool-display/config.json` → seed `~/.pi/agent/extensions/pi-tool-display/config.json` if missing (never overwrite; `/tool-display` UI rewrites it at runtime)
- then: `configs/pi-unipi-notify/config.json` → seed `~/.unipi/config/notify/config.json` if missing (never overwrite; the `/unipi:notify-settings` overlay and `/unipi:notify-event` rewrite it at runtime; copied `0600`, never symlinked)
- then: `configs/pi-goal/pi-goal.json` → seed `~/.pi/agent/pi-goal.json` if missing (never overwrite; the `/goal` settings UI rewrites it at runtime; pins `rpc.enabled: false` and the documented `continuationLimits` defaults)
- then: `configs/magic-context/magic-context.jsonc` → `${XDG_CONFIG_HOME}/cortexkit/magic-context.jsonc` (authoritative managed overlay: backup previous destination, then write on every install; `historian` seed-if-missing (template default when absent, operator value preserved); managed behavior defaults include `execute_threshold_tokens` (absolute-token historian trigger); never symlink)
- then: `configs/pi-plan-mode/config.json` → seed the missing managed keys of `~/.pi/agent/pi-plan-mode.json` (never overwrite; the `/plan` settings UI rewrites it at runtime; an explicit `defaultPlanTools` keeps Plan mode usable when a display extension re-registers built-in tool names)
- `GLOBAL_AGENTS.md` → `~/.pi/agent/AGENTS.md`
- `APPEND_SYSTEM.md` → `~/.pi/agent/APPEND_SYSTEM.md`
- retired surfaces: before each linking pass, `pruneDanglingLinks` removes `~/.pi/agent/...` symlinks whose repo source is gone (a rule/command/prompt/agent/chain/skill deleted from the package would otherwise linger). Scoped to symlinks only, whose link text resolves back into the package source dir and whose target no longer exists — real files, foreign operator symlinks, Windows junctions, and copy-only directories are never removed. Dangling rule links matter because `hkx-rules` fails open with a warning, putting a `cannot read rule ...` notice in front of every session; `scripts/tests/retired-surface-prune.mjs` pins the contract

### Scripts model

Package scripts fall into two buckets:

1. **Day-to-day npm scripts**
   - `npm run install-global` — Path B: sync package surfaces + merge agent settings/keybindings + update pi packages
   - `npm run validate` — enforce package surface contracts **and** dual-path manifest shape
   - `npm test` — versioned smoke under `scripts/tests/` (MCP merge + env-resolver guards)
   - `npm run mcp:apply-profile` — merge MCP templates into a pi MCP config

2. **Maintenance-only helpers**
   - direct `node scripts/...` tools used by maintainers
   - currently: `scripts/convert-agents-to-pi.mjs` for bulk-importing older agent definitions
   - currently: `scripts/shell-command-preflight.mjs` to check whether a shell command resolves in `tree-sitter-bash` (an unresolved parse makes pi-permission-system floor the whole command to an `<unparsed-bash-subtree>` prompt)
   - not part of install/runtime and intentionally not exposed as npm scripts

Prefer authoring new package surfaces in the current pi-native shape. Use conversion helpers only when importing older definitions. Keep Path A and Path B documentation in sync whenever install behavior changes.

## Tooling Architecture

This package assumes a pi tool stack centered on:

- **pi-fff** for high-performance search: `fffind`, `ffgrep`, `fff-multi-grep`
- **pi-lsp** for configured language-server diagnostics and source actions: `lsp_diagnostics`, `lsp_fix`
- **native read tools as fallback**: `grep`, `find`, always co-declared with `ffgrep` / `fffind` so no prompt depends on FFF alone
- **explicit extension providers per agent**: every agent that declares an extension tool also names that tool's provider in `subagentOnlyExtensions` (for example `npm:@ff-labs/pi-fff, npm:@narumitw/pi-lsp`). A foreground subagent child never loads the parent's ambient extensions, and pi-subagents fails the whole run when a declared tool is missing from the child registry, so the provider has to be loaded by the agent itself. `scripts/validate.mjs` enforces the pairing.
- core file / shell tools: `read`, `edit`, `write`, `ls`, `bash`

That means the intended workflow is:

1. discover with pi-fff (fallback to native `grep` / `find` when needed)
2. inspect with targeted `read` calls and pi-lsp diagnostics where a configured route applies
3. mutate narrowly with edit/write or a reviewed `lsp_fix` source action
4. validate with bash and repo-local scripts

## Where New Work Should Go

Use this decision guide.

### Add a command when

- the user needs a named operator entry point
- the workflow is something a human will invoke intentionally
- the guidance can stay compact

### Add a skill when

- the guidance should be reusable across many commands or agents
- it explains a method rather than a role
- it does not need to be an executable persona

### Add a rule when

- the content is short, narrow, and reminder-like
- it should stay low-noise

### Add an agent when

- a specialist role should be callable directly
- the role needs a clear tool boundary
- the same responsibility will be orchestrated repeatedly

### Add an orchestration skill when

- the stable value is the sequence of multiple agents
- the flow has a recurring plan / implement / review structure

### Add an extension when

- the behavior must happen at runtime through hooks or events
- it cannot be expressed as ordinary operator guidance

## Mutation Model

The package follows a simple mutation discipline:

- reviewers should stay read-only
- implementation agents should mutate narrowly
- multi-agent runs should keep a single writer for the active mutation step
- extensions should not silently do broad project mutation

## Design Principles

The package aims to be:

- **pi-native** — prefer pi concepts, tool names, and install surfaces
- **compact** — keep the core package small and readable
- **composable** — commands, skills, and agents should reinforce each other instead of duplicating each other
- **explicit** — runtime gates and install behavior should be easy to explain
- **maintainable** — repo-level rules and global guidance should stay clearly separated

## Related Docs

- `README.md` — package homepage and installation guide (English)
- `README.zh-CN.md` — package homepage and installation guide (Chinese)
- `docs/README.md` — documentation index and routing guide
- `docs/conversion-map.md` — current package surface map
- `docs/skill-routing.md` — primary skill choice when families overlap
- `docs/language-hooks.md` — narrower rule vs extension guidance for language/runtime behavior
- `docs/classifier-models.md` — classifier / decision model (System One) wiring and `codemode` usage
- `AGENTS.md` — repository maintenance rules
- `GLOBAL_AGENTS.md` — source of the global development handbook
- `APPEND_SYSTEM.md` — source of the global system-level tool discipline
