# Documentation Index

This directory holds the package documentation for `@hkx/pi-workflows` / `hkx-pi-workflows`.

Use this page when you need to decide **which doc to open**, not when you need the full surface inventory.

## Quick Routing

| Question | Open |
| --- | --- |
| How do I install or use the package day to day? | `../README.md` or `../README.zh-CN.md` (dual path: `pi install` vs `install-global`) |
| What does official `pi install` load vs full operator install? | `../README.md` / `../README.zh-CN.md` dual-path table + `architecture.md` Discovery and Install Model |
| Where does a new surface belong (command vs skill vs agent vs extension)? | `architecture.md` |
| What currently ships in this package? | `conversion-map.md` |
| Which skill should win when several could match? | `skill-routing.md` |
| Should this be a language rule or a runtime extension? | `language-hooks.md` |
| How do I wire a classifier / decision model (Jev, StartLux) and call it from `codemode`? | `classifier-models.md` |
| Should we adopt SoL-Pi mechanisms alongside Magic Context? | `research/sol-pi-recommendations.md` |
| How does instinct inventory + evolve work (Linux/Windows)? | `instinct-evolve-plan.md` + skill `instinct-evolve` |
| Which agents have a command/skill entrance (ECC port status)? | `command-agent-map.md` (formal map); `command-agent-map-checklist.md` (M1/M2 audit trail) |
| Where is the closed Unified Memory PRD (vault vs instinct vs OM)? | `prds/unified-memory-instinct-om.prd.md` + skill `unified-memory` |
| How should maintainers change this repository? | `../AGENTS.md` |
| What global development handbook gets installed? | `../GLOBAL_AGENTS.md` |
| What global system-level tool discipline gets installed? | `../APPEND_SYSTEM.md` |

## Docs In This Directory

### `architecture.md`

Package layering and surface boundaries.

Read this when you need to decide:

- whether something is a command, skill, rule, agent, or extension
- how discovery/install and mutation discipline fit together
- how the package surfaces interact at runtime

### `conversion-map.md`

Current package surface map.

Read this when you need:

- package identity
- the shipped inventory of commands, skills, rules, agents, extensions, and MCP surfaces
- intentionally excluded / deferred items
- naming conventions

This is a **final-state map**, not a migration diary.

### `skill-routing.md`

Primary-skill routing for overlapping skill families.

Read this when you need to decide:

- which skill is the primary entry for research, security, UI, product, config, or session quality
- what may stack after the primary skill
- how command/skill twins should split operator entry vs reusable guidance

### `instinct-evolve-plan.md`

Pi-native instinct store + evolve implementation plan (cross-platform).

Read this when you need:

- data roots on Linux vs Windows
- evolve thresholds and CLI surface
- legacy OM session-import boundary

### `command-agent-map.md`

Operator-facing command→agent entrance map (hkx port of ECC `COMMAND-AGENT-MAP.md`).

Read this when you need to decide:

- which command or skill enters a specific agent (with file:line evidence)
- how the orch skills compose agent sequences
- what differs from the upstream ECC map and what was deliberately not ported
- the formal 26/26 agent-entrance coverage table (R5)

### `command-agent-map-checklist.md`

M1/M2 audit-trail deliverable for the ECC `COMMAND-AGENT-MAP.md` port.

Read this when you need:

- the closed per-agent grade history (covered / partial / gap) with file:line evidence
- which M2 actions were taken (thin `/e2e`, `code-architect` catalogue entry, documentation-lookup cross-ref)

Frozen audit trail — the operator-facing map now lives in `command-agent-map.md`.

### `prds/unified-memory-instinct-om.prd.md`

Closed PRD for the homunculus memory vault (M0–M4 shipped).

Read this when you need:

- vault vs instinct vs OM boundaries and Non-Goals
- resolved scope/layout/`from-om` decisions
- acceptance evidence and milestone commits

### `language-hooks.md`

Rule vs extension guidance for language and runtime behavior.

Read this when you need to decide:

- whether guidance belongs in `rules/`, and which frontmatter shape (`description` only / `globs` / `condition` + `scope`) fits
- why rules work at all here (`extensions/hkx-rules.ts` injects them; pi does not read the directory) and what they cost (~2,515 tokens always-on, gated rules free until they fire)
- whether behavior must react to live tool events in `extensions/`
- how `hkx-language-quality.ts` and `hkx-gateguard.ts` are intended to behave
- where TUI appearance (statusline / working indicator) is documented (`architecture.md`, `conversion-map.md`, root README appearance section)

### `classifier-models.md`

Classifier (decision) model guidance: System One endpoints, `models.json` wiring, and `codemode` usage.

Read this when you need to decide:

- whether an endpoint speaks the System One protocol, and how to set `baseUrl` so pi appends `systemone` correctly
- how each provider's image wire format differs (`assets` / `images` / `state-image-urls`) and when the caller must write `<image>` markers
- why every `choice` question needs a fallback criterion (measured: without one, `choice: null` makes the parse fail and drops the answer)
- what a classifier cannot do (it is not a chat model, it never appears in `/model`)

### `sol-pi-overlap.md`

Advisory research note comparing NVIDIA `SoL-Pi` vs this package's extensions/skills.

Read this when you need to decide:

- how SoL-Pi's four mechanisms (Action Fusion / ObservationPack / Evidence-Preserving Reducer / Online Context Compact) map to Pi's tool/observation/delegation/context surfaces
- where this package already overlaps (neighbors: `hkx-language-quality`, `hkx-subagent-supervisor-auto-reply`, `hkx-session-summary`)
- what is currently a gap and which mechanisms are worth piloting
- the maintainer workflow for promoting a pilot into a shipped surface

This is an **advisory research record, not a shipped surface** — nothing here is installed or adopted.

### `research/sol-pi-recommendations.md`

Decision record for adopting or rejecting individual SoL-Pi mechanisms alongside Magic Context.
Read this when you need:

- the compaction-ownership decision and per-mechanism recommendations
- compatibility guardrails for Action Fusion and ObservationPack pilots
- the data-boundary constraint on remote evidence reduction
- the promotion gate from an isolated pilot to a shipped package surface

This is also **advisory only**: it does not install SoL-Pi or change operator configuration.

## Outside This Directory

These files live at the package root, but they complete the documentation set:

| File | Role |
| --- | --- |
| `../README.md` | Operator-facing homepage and installation guide (English) |
| `../README.zh-CN.md` | Operator-facing homepage and installation guide (Chinese) |
| `../AGENTS.md` | Repository maintenance rules for this package |
| `../GLOBAL_AGENTS.md` | Source for the installed global development handbook (`~/.pi/agent/AGENTS.md`) |
| `../APPEND_SYSTEM.md` | Source for the installed global system-level tool discipline (`~/.pi/agent/APPEND_SYSTEM.md`) |

## Recommended Reading Order

1. `../README.md` or `../README.zh-CN.md` — install and common workflows
2. `architecture.md` — how the package is layered
3. `conversion-map.md` — what currently ships
4. `skill-routing.md` — which skill to prefer when families overlap
5. `language-hooks.md` — only if you are changing rules or extensions
6. `prds/unified-memory-instinct-om.prd.md` — only if you need the closed vault PRD
7. `sol-pi-overlap.md` — advisory; only if evaluating SoL-Pi / context efficiency
8. `../AGENTS.md` — only if you are maintaining this repository

## Scripts And Helpers

Day-to-day package scripts live in `package.json`:

- `npm run install-global` — Path B full operator install (sync surfaces, merge settings/keybindings, `pi update --extensions`)
- `npm run validate` — surface contracts + dual-path manifest (`pi` + `pi-subagents`)
- `npm run mcp:apply-profile`
- `npm run instinct -- <init|status|evolve>` — instinct store / evolve CLI

Official package install (Path A) is **not** an npm script:

```bash
pi install git:git@github.com:Hkxtor/hkx-pi-workflows
```

Maintenance-only helpers stay as direct `node scripts/...` invocations. The current bulk-import helper is:

- `node scripts/convert-agents-to-pi.mjs`

That helper is **not** part of normal install/runtime use. Prefer writing new agents already in the current pi-native format.

## Maintenance Rule

When you add or rename a package doc under `docs/`:

1. Update this index.
2. Update the related-docs links in `../README.md`, `../AGENTS.md`, `architecture.md`, and `conversion-map.md` when the new doc is part of the main chain.
3. Add the path to `scripts/validate.mjs` `requiredFiles` if the document is authoritative package documentation.
