#!/usr/bin/env node
/**
 * Day-to-day package surface validator for @hkx/pi-workflows.
 *
 * npm entry: npm run validate
 *
 * Enforces the package contract for:
 * - required docs / metadata files
 * - package.json dual-path manifest (pi + pi-subagents)
 * - agents frontmatter and pi-native tools allowlist
 * - rejection of superseded tool aliases (search, lsp/ast_grep/ast_edit)
 * - native grep/find allowed only as co-resident fallback with ffgrep/fffind
 *
 * Frontmatter matching accepts both LF and CRLF.
 * This is a pure check: it never installs or mutates package surfaces.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const requiredFiles = [
	"package.json",
	"README.md",
	".mcp.json",
	"mcp-configs/mcp-servers.json",
	"AGENTS.md",
	"GLOBAL_AGENTS.md",
	"APPEND_SYSTEM.md",
	"docs/README.md",
	"docs/architecture.md",
	"docs/conversion-map.md",
	"docs/skill-routing.md",
	"docs/language-hooks.md",
	"docs/classifier-models.md",
	"configs/pi-permission-system/config.json",
	"configs/hkx-hookify/hookify.block-unparseable-powershell-control-flow.md",
	"configs/pi-lsp/pi-lsp.json",
	"configs/rpiv-advisor/advisor.json",
	"configs/pi-tool-display/config.json",
	"configs/pi-unipi-notify/config.json",
	"configs/pi-goal/pi-goal.json",
	"configs/magic-context/magic-context.jsonc",
	"configs/pi-plan-mode/config.json",
	"configs/agent-settings.json",
	"configs/keybindings.json",
	"agents/code-reviewer.md",
	// MF-4: versioned smoke suite (npm test). Do not re-gitignore these.
	"scripts/tests/run.mjs",
	"scripts/tests/merge-contract.mjs",
	"scripts/tests/resolve-env-vars.mjs",
	"scripts/tests/merge-agent-settings.mjs",
	// Platform-default (Windows shellPath/defaultTools) regression for
	// mergeAgentSettings; keep it versioned with the other settings smokes.
	"scripts/tests/merge-agent-settings-windows.mjs",
	// Windows pi-permission-system shellTools.powershell seed regression;
	// keep it versioned with the other permission-overlay smokes.
	"scripts/tests/merge-permission-config-windows.mjs",
	"scripts/tests/keybindings-install.mjs",
	"scripts/tests/install-resolver-guards.mjs",
	"scripts/tests/mcp-defaults.mjs",
	"scripts/tests/pi-lsp-migration.mjs",
	"scripts/tests/doc-skill-placeholder.mjs",
	// M4: apply-mcp-profile.mjs::main() process-level refuse integration suite.
	"scripts/tests/apply-mcp-profile.mjs",
	// C1: install-global ships mcp-resolver next to apply-mcp-profile.
	"scripts/tests/install-apply-packaging.mjs",
	// rpiv-advisor XDG seed (Path B; never overwrite operator modelKey).
	"scripts/tests/rpiv-advisor-seed.mjs",
	// pi-unipi-notify seed (Path B; never overwrite runtime panel edits).
	"scripts/tests/pi-unipi-notify-seed.mjs",
	// pi-goal seed (Path B; never overwrite /goal settings rewrites).
	"scripts/tests/pi-goal-seed.mjs",
	// pi-plan-mode managed-key seed (Path B; never overwrite /plan settings rewrites).
	"scripts/tests/pi-plan-mode-seed.mjs",
	// magic-context authoritative managed overlay (Path B; backup + overwrite).
	"scripts/tests/magic-context-install.mjs",
	// GateGuard, custom-header compatibility, and artifact auto-reply suites.
	"scripts/tests/gateguard-selfmatch.mjs",
	"scripts/tests/custom-header-compat.mjs",
	"scripts/tests/subagent-artifact-auto-reply.mjs",
	// Hookify rule parse/match/evaluate + Path B managed install suites.
	"scripts/tests/hookify-rules.mjs",
	"scripts/tests/hookify-install.mjs",
	// Shell command parse preflight (win32 fail-closed floor guard) suite.
	"scripts/tests/shell-command-preflight.mjs",
	// Rules layer: frontmatter/glob/condition parsing + event-level injection and
	// promotion. Two suites on purpose — the pure layer and the handler contract.
	"scripts/tests/rules-injection.mjs",
	"scripts/tests/rules-injection-handler.mjs",
	// Retirement contract: a rule/command/agent/skill removed from the repo
	// must not leave a dangling ~/.pi/agent symlink behind (hkx-rules would warn
	// on every session start).
	"scripts/tests/retired-surface-prune.mjs",
	// Extensions (Path A + B).
	"extensions/hkx-gateguard.ts",
	"extensions/hkx-hookify.ts",
	"extensions/hkx-rules.ts",
	"extensions/hkx-subagent-supervisor-auto-reply.ts",
	"extensions/hkx-language-quality.ts",
	"extensions/hkx-working-indicator.ts",
	"extensions/hkx-custom-header.ts",
	// MF-6: shared resolver / placeholder / unresolved-ref SSOT used by both
	// apply-mcp-profile.mjs and install.mjs. validate must fail if this module
	// disappears (the two install paths would diverge again).
	"scripts/lib/mcp-resolver.mjs",
	// Plan Canvas CLI (CommonJS under type:module package).
	"scripts/plan-canvas.cjs",
	// Shell command parse preflight (direct `node scripts/...` maintenance
	// helper; deliberately not an npm script per AGENTS.md).
	"scripts/shell-command-preflight.mjs",
	"scripts/lib/loopback-guard.cjs",
	"scripts/lib/plan-canvas/server.cjs",
	"scripts/lib/plan-canvas/sessions.cjs",
	"scripts/lib/plan-canvas/markdown.cjs",
	"scripts/lib/plan-canvas/sdk.cjs",
	"scripts/lib/plan-canvas/ui.cjs",
];

const allowedPiTools = new Set([
	"read",
	"write",
	"edit",
	"bash",
	"ls",
	"grep",
	"find",
	"ffgrep",
	"fffind",
	"fff-multi-grep",
	"web_search",
	"todo",
	"intercom",
	"contact_supervisor",
	"lsp_diagnostics",
	"lsp_fix",
]);

// Tools registered by an extension package rather than by Pi itself. Declaring
// one in an agent's `tools` list is not enough: foreground children never load
// the parent's ambient extensions, and pi-subagents fails the whole run when a
// declared tool is missing from the child registry. The agent must load the
// provider through `subagentOnlyExtensions` (or `extensions`).
const extensionToolProviders = new Map([
	["ffgrep", "npm:@ff-labs/pi-fff"],
	["fffind", "npm:@ff-labs/pi-fff"],
	["fff-multi-grep", "npm:@ff-labs/pi-fff"],
	["lsp_diagnostics", "npm:@narumitw/pi-lsp"],
	["lsp_fix", "npm:@narumitw/pi-lsp"],
	["web_search", "npm:pi-web-access"],
	["fetch_content", "npm:pi-web-access"],
	["get_search_content", "npm:pi-web-access"],
	["source_check", "npm:pi-web-access"],
	["todo", "npm:@juicesharp/rpiv-todo"],
]);

// Keep this list tracking the packages pi ships (verified against pi 1.8.0,
// which bundles pi-schema, pi-codemode, pi-mcp, and pi-telemetry alongside the
// older core packages). An extension that imports one of them must declare it
// as a wildcard peer, and listing one as a dependency would bundle a second
// copy of pi's runtime.
const piCorePackages = new Set([
	"@earendil-works/pi-ai",
	"@earendil-works/pi-agent-core",
	"@earendil-works/pi-coding-agent",
	"@earendil-works/pi-codemode",
	"@earendil-works/pi-mcp",
	"@earendil-works/pi-schema",
	"@earendil-works/pi-telemetry",
	"@earendil-works/pi-tui",
	"typebox",
]);

const errors = [];

function frontmatterField(frontmatter, field) {
	const re = new RegExp(`^${field}:\\s*(.*)$`, "m");
	const m = re.exec(frontmatter);
	if (!m) return null;
	return { value: m[1].trim() };
}

function isYamlQuotedScalar(value) {
	return (
		(value.startsWith('"') && value.endsWith('"')) ||
		(value.startsWith("'") && value.endsWith("'"))
	);
}

/**
 * YAML compact-mapping guard: unquoted scalars that contain ":" are invalid
 * for common frontmatter parsers (e.g. description: Foo: bar).
 */
function requireQuotedIfColon(relativePath, field, rawValue) {
	if (!rawValue || isYamlQuotedScalar(rawValue)) return [];
	if (!rawValue.includes(":")) return [];
	return [
		`${relativePath}: frontmatter field ${field} must be quoted when the value contains ":"`,
	];
}

function requireFrontmatter(
	relativePath,
	text,
	requiredFields = ["description"],
) {
	const local = [];
	const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
	if (!match) return [`${relativePath}: missing complete frontmatter block`];

	const frontmatter = match[1];
	for (const field of requiredFields) {
		const entry = frontmatterField(frontmatter, field);
		if (!entry || entry.value.length === 0) {
			local.push(`${relativePath}: missing frontmatter field ${field}`);
			continue;
		}
		// description is free-form prose and frequently contains colons; force quotes.
		if (field === "description") {
			local.push(...requireQuotedIfColon(relativePath, field, entry.value));
		}
	}
	return local;
}

function parseToolsList(raw) {
	if (!raw) return [];
	try {
		if (raw.startsWith("[")) return JSON.parse(raw);
	} catch {
		// fall through
	}
	return raw
		.replace(/[[\]"]/g, "")
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
}

// Shared env-var name charset. MUST match `ENV_VAR_NAME` in
// scripts/apply-mcp-profile.mjs so the lint catches any `${VAR}` reference
// the resolver would silently skip. Keep them in sync; if one changes, the
// other must change too. (See MF-1 / SV-1 in the adversarial review.)
const ENV_VAR_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const ENV_REF_GLOBAL = /\$\{([^}]+)\}/g;
// Pre-fix placeholder literals that must NEVER ship in catalog entries after
// the P1 hardening. Templates must use ${VAR} backed by real env values.
const PLACEHOLDER_LITERAL = /^(YOUR_.*|.*_HERE|REPLACE_ME|<.*>)$/;

async function collectJsonFiles(dir) {
	const out = [];
	async function walk(d) {
		let ents;
		try {
			ents = await fs.readdir(d, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of ents) {
			const p = path.join(d, e.name);
			if (e.isDirectory()) await walk(p);
			else if (e.name.endsWith(".json")) out.push(p);
		}
	}
	await walk(dir);
	return out;
}

/**
 * Lint every JSON file under mcp-configs/ for the catalog-level invariants
 * that close MF-1's recurrence path (SV-1 / silent-failure F2):
 *   - every `${VAR}` reference must match the resolver's shared charset, so it
 *     is actually substitutable (otherwise the resolver would leave it literal);
 *   - every `requiresEnv` entry must be paired with a matching `${VAR}`
 *     reference somewhere in the same server's config (env/headers/args), so
 *     the required-env guard is not redundant decoration;
 *   - no `YOUR_*_HERE` / `REPLACE_ME` / angle-bracket placeholder literals
 *     may ship in catalog values (the P1 hardening removed these and made
 *     `apply-mcp-profile` refuse to persist them).
 */
function lintMcpServerEntry(relativePath, serverName, server, errors) {
	if (!server || typeof server !== "object") return;
	const refs = new Set();
	const scanValue = (where, v) => {
		if (typeof v === "string") {
			for (const m of v.matchAll(ENV_REF_GLOBAL)) {
				const name = m[1];
				refs.add(name);
				if (!ENV_VAR_NAME_PATTERN.test(name)) {
					errors.push(
						`${relativePath}: server ${JSON.stringify(serverName)} references \${${name}} at ${where}, which does not match the resolver charset [A-Za-z_][A-Za-z0-9_-]*. The resolver would leave it literal; fix the name or widen ENV_VAR_NAME in apply-mcp-profile.mjs.`,
					);
				}
				if (PLACEHOLDER_LITERAL.test(name)) {
					errors.push(
						`${relativePath}: server ${JSON.stringify(serverName)} references a placeholder-looking name \${${name}} at ${where}. Use a real env-var name backed by requiresEnv.`,
					);
				}
			}
			if (PLACEHOLDER_LITERAL.test(v)) {
				errors.push(
					`${relativePath}: server ${JSON.stringify(serverName)} has a placeholder literal at ${where}: ${JSON.stringify(v)}. Catalog values must use ${VAR} references, not YOUR_*_HERE/REPLACE_ME.`,
				);
			}
		} else if (Array.isArray(v)) {
			v.forEach((item, i) => scanValue(`${where}[${i}]`, item));
		} else if (v && typeof v === "object") {
			for (const [k, val] of Object.entries(v)) scanValue(`${where}.${k}`, val);
		}
	};
	for (const field of ["env", "headers"]) {
		if (server[field] && typeof server[field] === "object")
			scanValue(field, server[field]);
	}
	if (Array.isArray(server.args)) scanValue("args", server.args);
	if (typeof server.command === "string") scanValue("command", server.command);
	if (typeof server.url === "string") scanValue("url", server.url);

	const requiresEnv = Array.isArray(server.requiresEnv)
		? server.requiresEnv
		: [];
	for (const name of requiresEnv) {
		if (!ENV_VAR_NAME_PATTERN.test(name)) {
			errors.push(
				`${relativePath}: server ${JSON.stringify(serverName)} declares requiresEnv entry ${JSON.stringify(name)} which does not match the resolver charset [A-Za-z_][A-Za-z0-9_-]*.`,
			);
		}
		if (!refs.has(name)) {
			errors.push(
				`${relativePath}: server ${JSON.stringify(serverName)} declares requiresEnv entry ${JSON.stringify(name)} but no matching \${${name}} reference appears in its env/headers/args.`,
			);
		}
	}
}

async function lintMcpConfigs(errors) {
	const dir = path.join(root, "mcp-configs");
	let files;
	try {
		files = await collectJsonFiles(dir);
	} catch {
		return; // missing-dir is already flagged by requiredFiles
	}
	for (const file of files) {
		const relativePath = path.relative(root, file);
		let obj;
		try {
			obj = JSON.parse(await fs.readFile(file, "utf8"));
		} catch (err) {
			errors.push(`${relativePath}: invalid JSON: ${err.message}`);
			continue;
		}
		const servers = obj && typeof obj === "object" && obj.mcpServers;
		if (!servers || typeof servers !== "object") continue;
		for (const [name, srv] of Object.entries(servers)) {
			lintMcpServerEntry(relativePath, name, srv, errors);
		}
	}
}

async function collectMdFiles(dir) {
	const out = [];
	async function walk(d) {
		let ents;
		try {
			ents = await fs.readdir(d, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of ents) {
			const p = path.join(d, e.name);
			if (e.isDirectory()) await walk(p);
			else if (e.name.endsWith(".md")) out.push(p);
		}
	}
	await walk(dir);
	return out;
}

/**
 * Skill cross-references.
 *
 * A `## Related` (or Routing) list item that begins with a backticked name is an
 * explicit claim that the target exists. That narrow shape is the only one checked.
 *
 * Measured before settling on it: a broader rule (any backticked kebab-case token on a
 * reference-looking line) produced 43 hits, of which 12 survived adding `agents/` to the
 * namespace and every one was a value rather than a reference — `no-verdict`,
 * `tabular-nums`, `aria-describedby`, the `from-om` subcommand, `code-tour`'s profile
 * names. Those would have been permanent false positives. Only the list-item shape is
 * checked, which currently covers 98 declarations with no noise.
 *
 * Only the first backticked name on a line is checked. `- \`a\` / \`b\` — desc` therefore
 * validates `a` and trusts the rest, which is the intended direction: this guard exists
 * to catch a reference to something that was never created, not to police formatting.
 */
async function lintSkillReferences(errors) {
	const namespace = new Set();

	const addDir = async (dir, strip) => {
		let entries;
		try {
			entries = await fs.readdir(path.join(root, dir));
		} catch {
			return;
		}
		for (const entry of entries) namespace.add(entry.replace(strip, ""));
	};

	await addDir("agents", /\.md$/);
	await addDir("commands", /\.md$/);
	await addDir("rules", /\.(md|mdc)$/);

	let skillEntries;
	try {
		skillEntries = await fs.readdir(path.join(root, "skills"), {
			withFileTypes: true,
		});
	} catch {
		return;
	}

	const skillFiles = [];
	for (const entry of skillEntries) {
		if (!entry.isDirectory()) continue;
		const file = path.join(root, "skills", entry.name, "SKILL.md");
		try {
			await fs.access(file);
		} catch {
			continue;
		}
		skillFiles.push(file);
		namespace.add(entry.name);
	}

	// A skill's `name:` may differ from its directory name
	// (session-summary ships as hkx-session-summary); both are valid targets.
	for (const file of skillFiles) {
		const text = await fs.readFile(file, "utf8");
		const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
		if (!fm) continue;
		const name = frontmatterField(fm[1], "name");
		if (name && name.value) namespace.add(name.value);
	}

	for (const file of skillFiles) {
		const relativePath = path.relative(root, file);
		const text = await fs.readFile(file, "utf8");
		let inRelated = false;
		for (const line of text.split("\n")) {
			if (/^#{2,3}\s/.test(line)) {
				inRelated = /related|routing/i.test(line);
				continue;
			}
			if (!inRelated) continue;
			const match = /^\s*[-*]\s+`([a-z][a-z0-9-]+)`/.exec(line);
			if (!match) continue;
			if (namespace.has(match[1])) continue;
			errors.push(
				`${relativePath}: Related section references "${match[1]}", which is not a skill, agent, command, or rule`,
			);
		}
	}
}

/**
 * Orch skill sequence ownership.
 *
 * Packaged chains are retired, so `orch-pipeline` is the one place that declares
 * which agents run and in what order; the operation skills own only policy. The
 * chain parser used to enforce that split by comparing each skill against its
 * `backing-chain`; with the chains gone the comparison is gone with it.
 *
 * The split had already failed once without enforcement: `orch-pipeline` said
 * Implement -> `tdd-guide` for every operation while `orch-refine-code` used
 * `refactor-cleaner`. Two text checks keep it honest without a chain file:
 *
 * 1. An operation skill must not restate the sequence. A `## Agent N` / `## Step N`
 *    heading is the shape a restated sequence takes, and is where that drift lived.
 * 2. An operation skill may name an agent only if `orch-pipeline` names it too.
 *    Naming an agent the engine does not route is how a second, unreviewed
 *    sequence starts.
 *
 * Only agents that exist under `agents/` are checked, so prose may still mention
 * a command or a skill without tripping either rule.
 */
async function lintOrchSkillSequences(errors) {
	const pipelineFile = path.join(root, "skills", "orch-pipeline", "SKILL.md");
	let pipeline;
	try {
		pipeline = await fs.readFile(pipelineFile, "utf8");
	} catch {
		return;
	}

	const operationSkills = [
		"orch-add-feature",
		"orch-change-feature",
		"orch-fix-defect",
		"orch-refine-code",
		"orch-build-mvp",
		"orch-review",
	];

	let agentEntries;
	try {
		agentEntries = await fs.readdir(path.join(root, "agents"));
	} catch {
		return;
	}
	const agentNames = new Set(
		agentEntries
			.filter((entry) => entry.endsWith(".md"))
			.map((entry) => entry.replace(/\.md$/, "")),
	);

	for (const skill of operationSkills) {
		const file = path.join(root, "skills", skill, "SKILL.md");
		let text;
		try {
			text = await fs.readFile(file, "utf8");
		} catch {
			continue;
		}
		const relativePath = path.relative(root, file);

		const restated = /^#{2,3}\s+(?:Agent|Step)\s+\d+\b/m.exec(text);
		if (restated) {
			errors.push(
				`${relativePath}: restates the agent sequence ("${restated[0].trim()}"); the sequence is declared once in skills/orch-pipeline/SKILL.md`,
			);
		}

		const named = new Set();
		for (const match of text.matchAll(/`([a-z][a-z0-9-]+)`/g)) {
			const name = match[1];
			if (!agentNames.has(name) || named.has(name)) continue;
			named.add(name);
			if (pipeline.includes(`\`${name}\``)) continue;
			errors.push(
				`${relativePath}: names agent "${name}", which skills/orch-pipeline/SKILL.md does not route`,
			);
		}
	}
}

async function main() {
	for (const rel of requiredFiles) {
		try {
			await fs.access(path.join(root, rel));
		} catch {
			errors.push(`missing required file: ${rel}`);
		}
	}

	// package.json shape
	let pkg;
	try {
		pkg = JSON.parse(
			await fs.readFile(path.join(root, "package.json"), "utf8"),
		);
	} catch (err) {
		errors.push(`package.json: ${err.message}`);
		pkg = {};
	}
	if (pkg.name !== "@hkx/pi-workflows") {
		errors.push(
			`package.json name should be @hkx/pi-workflows (got ${pkg.name})`,
		);
	}
	if (!pkg.pi) errors.push("package.json missing pi block");
	if (pkg.omp)
		errors.push(
			"package.json still has omp block — remove for pi-native package",
		);
	// MF-4: package must expose a runnable smoke suite via `npm test`.
	// Pre-fix the suite lived only under gitignored scripts/_smoke/ and there
	// was no scripts.test entry — ~62 of ~67 P1 behavior lines were unexercised
	// in any versioned/CI path.
	const scripts =
		pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {};
	if (typeof scripts.test !== "string" || scripts.test.trim().length === 0) {
		errors.push(
			"package.json scripts.test is required (MF-4: wire versioned smoke via `npm test`)",
		);
	} else if (!String(scripts.test).includes("scripts/tests")) {
		errors.push(
			"package.json scripts.test should invoke the versioned suite under scripts/tests/",
		);
	}

	// Official pi package resources (pi install / package gallery)
	const pi = pkg.pi && typeof pkg.pi === "object" ? pkg.pi : {};
	const keywords = Array.isArray(pkg.keywords) ? pkg.keywords : [];
	if (!keywords.includes("pi-package")) {
		errors.push('package.json keywords must include "pi-package"');
	}
	for (const key of ["extensions", "skills", "prompts"]) {
		if (!Array.isArray(pi[key]) || pi[key].length === 0) {
			errors.push(`package.json pi.${key} must be a non-empty array`);
		}
	}
	// Superseded / non-native top-level pi keys (use prompts + pi-subagents instead)
	for (const banned of ["commands", "agents", "chains", "rules", "name"]) {
		if (Object.hasOwn(pi, banned)) {
			errors.push(
				`package.json pi.${banned} is not a native pi package field — use pi.prompts / pi-subagents / install-global instead`,
			);
		}
	}
	if (
		Array.isArray(pi.prompts) &&
		!pi.prompts.some((p) => String(p).includes("commands"))
	) {
		errors.push(
			'package.json pi.prompts should reference "./commands" (repo keeps commands/ on disk)',
		);
	}
	if (Object.hasOwn(pi, "themes")) {
		errors.push(
			"package.json pi.themes is not shipped by this package (custom themes removed)",
		);
	}

	// Pi bundles its core packages. Extensions that import them must declare
	// wildcard peers, never runtime dependencies. Also reject the unrelated npm
	// package named `pi`, which is not the Pi Coding Agent host.
	const dependencies =
		pkg.dependencies && typeof pkg.dependencies === "object"
			? pkg.dependencies
			: {};
	const peerDependencies =
		pkg.peerDependencies && typeof pkg.peerDependencies === "object"
			? pkg.peerDependencies
			: {};
	if (Object.hasOwn(dependencies, "pi")) {
		errors.push(
			'package.json dependencies.pi is the unrelated npm "pi" package; use @earendil-works/pi-coding-agent as a wildcard peer instead',
		);
	}
	for (const packageName of piCorePackages) {
		if (Object.hasOwn(dependencies, packageName)) {
			errors.push(
				`package.json dependencies must not bundle Pi core package ${packageName}; declare it in peerDependencies with "*"`,
			);
		}
	}
	const importedPiCorePackages = new Set();
	for (const extensionPath of Array.isArray(pi.extensions) ? pi.extensions : []) {
		if (typeof extensionPath !== "string" || extensionPath.startsWith("!")) {
			continue;
		}
		let source;
		try {
			source = await fs.readFile(path.resolve(root, extensionPath), "utf8");
		} catch {
			continue;
		}
		for (const match of source.matchAll(
			/["'](@earendil-works\/pi-(?:ai|agent-core|coding-agent|codemode|mcp|schema|telemetry|tui)(?:\/[^"']*)?|typebox)["']/g,
		)) {
			const specifier = match[1];
			const packageName = specifier.startsWith("@")
				? specifier.split("/").slice(0, 2).join("/")
				: specifier.split("/")[0];
			importedPiCorePackages.add(packageName);
		}
	}
	for (const packageName of importedPiCorePackages) {
		if (peerDependencies[packageName] !== "*") {
			errors.push(
				`package.json peerDependencies.${packageName} must be "*" because a shipped extension imports it`,
			);
		}
	}

	// Path B must not force a custom theme via managed settings
	try {
		const agentSettings = JSON.parse(
			await fs.readFile(
				path.join(root, "configs", "agent-settings.json"),
				"utf8",
			),
		);
		if (Object.hasOwn(agentSettings, "theme")) {
			errors.push(
				`configs/agent-settings.json must not set theme (got ${JSON.stringify(agentSettings.theme)})`,
			);
		}
	} catch (err) {
		if (err && err.code !== "ENOENT") {
			errors.push(`configs/agent-settings.json: ${err.message}`);
		}
	}

	// Path B managed keybindings. Values follow Pi's string-or-string[] schema.
	try {
		const keybindings = JSON.parse(
			await fs.readFile(path.join(root, "configs", "keybindings.json"), "utf8"),
		);
		if (!keybindings || typeof keybindings !== "object" || Array.isArray(keybindings)) {
			errors.push("configs/keybindings.json: must be a JSON object");
		} else {
			for (const [action, value] of Object.entries(keybindings)) {
				const bindings = Array.isArray(value) ? value : [value];
				if (
					(typeof value !== "string" && !Array.isArray(value)) ||
					bindings.some(
						(binding) =>
							typeof binding !== "string" || binding.trim().length === 0,
					)
				) {
					errors.push(
						`configs/keybindings.json: ${action} must be a key string or string array`,
					);
				}
				if (bindings.includes("ctrl+shift+g")) {
					errors.push(
						`configs/keybindings.json: ${action} must not claim ctrl+shift+g (kept unclaimed for operator extensions)`,
					);
				}
			}
		}
	} catch (err) {
		if (err && err.code !== "ENOENT") {
			errors.push(`configs/keybindings.json: invalid JSON: ${err.message}`);
		}
	}

	// pi-subagents discovery (agents from installed packages)
	const piSub =
		pkg["pi-subagents"] && typeof pkg["pi-subagents"] === "object"
			? pkg["pi-subagents"]
			: null;
	if (!piSub) {
		errors.push(
			'package.json missing "pi-subagents" block for agents discovery',
		);
	} else {
		if (!Array.isArray(piSub.agents) || piSub.agents.length === 0) {
			errors.push(
				"package.json pi-subagents.agents must be a non-empty array",
			);
		}
		// Chains are retired: pi-subagents removed durable chain definitions, so a
		// declared chains/ path would ship files nothing reads.
		if (piSub.chains !== undefined) {
			errors.push(
				"package.json pi-subagents.chains is retired: pi-subagents removed durable chain definitions",
			);
		}
	}

	// External extension config overlay (managed by this package, not shipped as TS)
	const permissionConfigPath = path.join(
		root,
		"configs",
		"pi-permission-system",
		"config.json",
	);
	try {
		const permissionConfig = JSON.parse(
			await fs.readFile(permissionConfigPath, "utf8"),
		);
		if (!permissionConfig || typeof permissionConfig !== "object") {
			errors.push(
				"configs/pi-permission-system/config.json: must be a JSON object",
			);
		} else if (!permissionConfig.permission) {
			errors.push(
				"configs/pi-permission-system/config.json: missing permission block",
			);
		} else if (permissionConfig.yoloMode !== undefined) {
			// Retired runtime knob: pi-permission-system still parses it, but warns
			// on every session start that it is no longer read.
			errors.push(
				"configs/pi-permission-system/config.json: retired key yoloMode (auto-approve is per session: pi --auto-approve or /permission-system:auto-approve)",
			);
		}
	} catch (err) {
		if (err && err.code !== "ENOENT") {
			errors.push(
				`configs/pi-permission-system/config.json: invalid JSON: ${err.message}`,
			);
		}
	}

	// Managed primary-language pi-lsp configuration.
	const piLspConfigPath = path.join(root, "configs", "pi-lsp", "pi-lsp.json");
	try {
		const piLspConfig = JSON.parse(await fs.readFile(piLspConfigPath, "utf8"));
		if (
			!piLspConfig ||
			typeof piLspConfig !== "object" ||
			Array.isArray(piLspConfig)
		) {
			errors.push("configs/pi-lsp/pi-lsp.json: must be a JSON object");
		} else {
			for (const routeName of [
				"biome",
				"ty",
				"ruff",
				"rust-analyzer",
				"gopls",
			]) {
				const route = piLspConfig[routeName];
				if (!route || typeof route !== "object" || Array.isArray(route)) {
					errors.push(`configs/pi-lsp/pi-lsp.json: missing ${routeName} route`);
					continue;
				}
				if (
					!Array.isArray(route.command) ||
					route.command.length === 0 ||
					!route.command.every((part) => typeof part === "string" && part)
				) {
					errors.push(
						`configs/pi-lsp/pi-lsp.json: ${routeName}.command must be a non-empty string array`,
					);
				}
				if (
					!Array.isArray(route.extensions) ||
					route.extensions.length === 0 ||
					!route.extensions.every(
						(extension) =>
							typeof extension === "string" && extension.startsWith("."),
					)
				) {
					errors.push(
						`configs/pi-lsp/pi-lsp.json: ${routeName}.extensions must be a non-empty file-extension array`,
					);
				}
			}
		}
	} catch (err) {
		errors.push(`configs/pi-lsp/pi-lsp.json: invalid JSON: ${err.message}`);
	}

	// Portable rpiv-advisor seed (XDG; no machine-local modelKey)
	const advisorConfigPath = path.join(
		root,
		"configs",
		"rpiv-advisor",
		"advisor.json",
	);
	try {
		const advisorConfig = JSON.parse(
			await fs.readFile(advisorConfigPath, "utf8"),
		);
		if (!advisorConfig || typeof advisorConfig !== "object") {
			errors.push("configs/rpiv-advisor/advisor.json: must be a JSON object");
		} else {
			if (Object.hasOwn(advisorConfig, "modelKey")) {
				errors.push(
					"configs/rpiv-advisor/advisor.json: do not version machine-local modelKey; operators pick via /advisor",
				);
			}
			if (
				advisorConfig.effort !== undefined &&
				typeof advisorConfig.effort !== "string"
			) {
				errors.push(
					"configs/rpiv-advisor/advisor.json: effort must be a string when present",
				);
			}
			if (
				advisorConfig.disabledForModels !== undefined &&
				!Array.isArray(advisorConfig.disabledForModels)
			) {
				errors.push(
					"configs/rpiv-advisor/advisor.json: disabledForModels must be an array when present",
				);
			}
			const guidance = advisorConfig.guidance;
			if (guidance !== undefined) {
				if (!guidance || typeof guidance !== "object") {
					errors.push(
						"configs/rpiv-advisor/advisor.json: guidance must be an object when present",
					);
				} else {
					if (
						guidance.promptSnippet !== undefined &&
						(typeof guidance.promptSnippet !== "string" ||
							guidance.promptSnippet.length === 0)
					) {
						errors.push(
							"configs/rpiv-advisor/advisor.json: guidance.promptSnippet must be a non-empty string",
						);
					}
					if (guidance.promptGuidelines !== undefined) {
						const ok =
							Array.isArray(guidance.promptGuidelines) &&
							guidance.promptGuidelines.length > 0 &&
							guidance.promptGuidelines.every(
								(s) => typeof s === "string" && s.length > 0,
							);
						if (!ok) {
							errors.push(
								"configs/rpiv-advisor/advisor.json: guidance.promptGuidelines must be a non-empty string array",
							);
						}
					}
				}
			}
		}
	} catch (err) {
		if (err && err.code !== "ENOENT") {
			errors.push(
				`configs/rpiv-advisor/advisor.json: invalid JSON: ${err.message}`,
			);
		}
	}

	// Portable pi-tool-display seed (extension settings UI rewrites it at runtime)
	const toolDisplayConfigPath = path.join(
		root,
		"configs",
		"pi-tool-display",
		"config.json",
	);
	try {
		const toolDisplayConfig = JSON.parse(
			await fs.readFile(toolDisplayConfigPath, "utf8"),
		);
		if (!toolDisplayConfig || typeof toolDisplayConfig !== "object") {
			errors.push(
				"configs/pi-tool-display/config.json: must be a JSON object",
			);
		} else {
			if (
				toolDisplayConfig.debug !== undefined &&
				typeof toolDisplayConfig.debug !== "boolean"
			) {
				errors.push(
					"configs/pi-tool-display/config.json: debug must be a boolean when present",
				);
			}
			for (const key of [
				"readOutputMode",
				"searchOutputMode",
				"mcpOutputMode",
				"bashOutputMode",
				"diffViewMode",
				"diffIndicatorMode",
			]) {
				const v = toolDisplayConfig[key];
				if (v !== undefined && typeof v !== "string") {
					errors.push(
						`configs/pi-tool-display/config.json: ${key} must be a string when present`,
					);
				}
			}
		}
	} catch (err) {
		if (err && err.code !== "ENOENT") {
			errors.push(
				`configs/pi-tool-display/config.json: invalid JSON: ${err.message}`,
			);
		}
	}

	// Portable @pi-unipi/notify seed (the extension's settings overlay rewrites
	// it at runtime). Validate the exact operator-pinned contract: native desktop
	// notifications only, exactly three enabled events (`agent_settled`,
	// `ask_user_prompt`, `permission_request`), `agent_end` pinned off too so
	// turn-end completion noise stays silent, every other event pinned
	// off so an upstream default flip cannot silently enable one.
	const unipiNotifyConfigPath = path.join(
		root,
		"configs",
		"pi-unipi-notify",
		"config.json",
	);
	try {
		const unipiNotifyConfig = JSON.parse(
			await fs.readFile(unipiNotifyConfigPath, "utf8"),
		);
		const unipiPath = "configs/pi-unipi-notify/config.json";
		if (
			!unipiNotifyConfig ||
			typeof unipiNotifyConfig !== "object" ||
			Array.isArray(unipiNotifyConfig)
		) {
			errors.push(`${unipiPath}: must be a JSON object`);
		} else {
			const assert = (cond, msg) => {
				if (!cond) errors.push(`${unipiPath}: ${msg}`);
			};
			assert(
				JSON.stringify(unipiNotifyConfig.defaultPlatforms) ===
					JSON.stringify(["native"]),
				'defaultPlatforms must be ["native"] (native desktop notifications only)',
			);
			assert(
				unipiNotifyConfig.native?.enabled === true,
				"native.enabled must be true",
			);
			assert(
				unipiNotifyConfig.native?.suppressWhenFocused === true,
				"native.suppressWhenFocused must be true",
			);
			assert(
				unipiNotifyConfig.renotify?.enabled === false,
				"renotify.enabled must be false (low-noise managed default)",
			);
			assert(
				unipiNotifyConfig.renotify?.intervalMs === 120000,
				"renotify.intervalMs must be 120000",
			);
			assert(
				unipiNotifyConfig.renotify?.maxRepeats === 3,
				"renotify.maxRepeats must be 3",
			);
			assert(
				JSON.stringify(
					Object.keys(unipiNotifyConfig.renotify ?? {}).sort(),
				) === JSON.stringify(["enabled", "intervalMs", "maxRepeats"]),
				"renotify must pin exactly enabled, intervalMs, and maxRepeats",
			);
			const enabledEvents = [
				"agent_settled",
				"ask_user_prompt",
				"permission_request",
			];
			const disabledEvents = [
				"agent_end",
				"workflow_end",
				"ralph_loop_end",
				"mcp_server_error",
				"memory_consolidated",
				"session_shutdown",
			];
			const events = unipiNotifyConfig.events;
			if (!events || typeof events !== "object" || Array.isArray(events)) {
				errors.push(`${unipiPath}: events must be a JSON object`);
			} else {
				const expectedKeys = [...enabledEvents, ...disabledEvents].sort();
				assert(
					JSON.stringify(Object.keys(events).sort()) ===
						JSON.stringify(expectedKeys),
					`events must pin exactly the ${expectedKeys.length} known keys; an omitted key inherits the upstream default`,
				);
				for (const name of enabledEvents) {
					assert(
						events[name]?.enabled === true,
						`events.${name}.enabled must be true`,
					);
				}
				for (const name of disabledEvents) {
					assert(
						events[name]?.enabled === false,
						`events.${name}.enabled must be false`,
					);
				}
				for (const [name, cfg] of Object.entries(events)) {
					assert(
						Array.isArray(cfg?.platforms) && cfg.platforms.length === 0,
						`events.${name}.platforms must be [] so every event inherits the native-only default`,
					);
				}
			}
			assert(
				unipiNotifyConfig.gotify?.enabled === false,
				"gotify.enabled must be false",
			);
			assert(
				unipiNotifyConfig.telegram?.enabled === false,
				"telegram.enabled must be false",
			);
			assert(
				unipiNotifyConfig.recap?.enabled === false,
				"recap.enabled must be false",
			);
			assert(
				!Object.hasOwn(unipiNotifyConfig, "ntfy"),
				"ntfy is not part of config.json (it lives in the separate ntfy.json); do not version it here",
			);
		}
	} catch (err) {
		if (err && err.code !== "ENOENT") {
			errors.push(
				`configs/pi-unipi-notify/config.json: invalid JSON: ${err.message}`,
			);
		}
	}

	// Portable @narumitw/pi-goal seed (the /goal settings UI rewrites it at
	// runtime). Pinned contract: managed-run RPC off, and the documented
	// continuationLimits so an upstream default flip cannot silently widen
	// automatic work.
	const piGoalConfigPath = path.join(
		root,
		"configs",
		"pi-goal",
		"pi-goal.json",
	);
	try {
		const piGoalConfig = JSON.parse(
			await fs.readFile(piGoalConfigPath, "utf8"),
		);
		const piGoalTemplatePath = "configs/pi-goal/pi-goal.json";
		if (
			!piGoalConfig ||
			typeof piGoalConfig !== "object" ||
			Array.isArray(piGoalConfig)
		) {
			errors.push(`${piGoalTemplatePath}: must be a JSON object`);
		} else {
			if (piGoalConfig.rpc?.enabled !== false) {
				errors.push(
					`${piGoalTemplatePath}: rpc.enabled must be false (the managed-run RPC has no authentication layer)`,
				);
			}
			if (piGoalConfig.continuationLimits?.automaticTurns !== 25) {
				errors.push(
					`${piGoalTemplatePath}: continuationLimits.automaticTurns must be 25 (managed default)`,
				);
			}
			if (piGoalConfig.continuationLimits?.noProgressTurns !== 3) {
				errors.push(
					`${piGoalTemplatePath}: continuationLimits.noProgressTurns must be 3 (managed default)`,
				);
			}
		}
	} catch (err) {
		if (err && err.code !== "ENOENT") {
			errors.push(
				`configs/pi-goal/pi-goal.json: invalid JSON: ${err.message}`,
			);
		}
	}

	// Authoritative managed overlay for @cortexkit/pi-magic-context.
	// Magic Context owns compaction; pi native compaction is disabled in
	// configs/agent-settings.json. Validate the full requested contract
	// (every field the operator pinned) and the complementary compaction
	// ownership between the two files.
	const magicContextConfigPath = path.join(
		root,
		"configs",
		"magic-context",
		"magic-context.jsonc",
	);
	let magicContextParseOk = true;
	let magicContextConfig;
	try {
		magicContextConfig = JSON.parse(
			await fs.readFile(magicContextConfigPath, "utf8"),
		);
	} catch (err) {
		magicContextParseOk = false;
		if (err && err.code !== "ENOENT") {
			errors.push(
				`configs/magic-context/magic-context.jsonc: invalid JSON: ${err.message}`,
			);
		}
	}
	// Track parse success separately so a valid-JSON-but-non-object value
	// (null, false, 0, "") cannot bypass the object-shape check. A bare
	// null template must fail "must be a JSON object", not silently skip.
	if (magicContextParseOk) {
		if (
			!magicContextConfig ||
			typeof magicContextConfig !== "object" ||
			Array.isArray(magicContextConfig)
		) {
			errors.push(
				"configs/magic-context/magic-context.jsonc: must be a JSON object",
			);
		} else {
			const mc = magicContextConfig;
			const mcPath = "configs/magic-context/magic-context.jsonc";
			const assert = (cond, msg) => {
				if (!cond) errors.push(`${mcPath}: ${msg}`);
			};
			const numberInRange = (value, min, max) =>
				typeof value === "number" &&
				Number.isInteger(value) &&
				value >= min &&
				value <= max;
			assert(mc.enabled === true, "enabled must be true (managed overlay)");
			assert(mc.auto_update === true, "auto_update must be true");
			assert(mc.language === "zh", 'language must be "zh"');
			assert(mc.cache_ttl === "5m", 'cache_ttl must be "5m"');
			assert(mc.execute_threshold_percentage === 65, "execute_threshold_percentage must be 65");
			// execute_threshold_tokens pins the compaction/historian trigger to an
			// absolute token count instead of a window-relative percentage, so the
			// trigger point does not drift across models with different context
			// windows. Upstream accepts a per-model map only (never a bare number),
			// clamps at 90% x context_limit, and allows 5_000..2_000_000.
			assert(
				mc.execute_threshold_tokens &&
					typeof mc.execute_threshold_tokens === "object" &&
					!Array.isArray(mc.execute_threshold_tokens),
				"execute_threshold_tokens must be a per-model object (no bare number)",
			);
			if (
				mc.execute_threshold_tokens &&
				typeof mc.execute_threshold_tokens === "object" &&
				!Array.isArray(mc.execute_threshold_tokens)
			) {
				const tokenEntries = Object.entries(mc.execute_threshold_tokens);
				assert(
					tokenEntries.length > 0,
					"execute_threshold_tokens must not be empty",
				);
				for (const [key, value] of tokenEntries) {
					assert(
						numberInRange(value, 5_000, 2_000_000),
						`execute_threshold_tokens.${key} must be an integer in 5000..2000000`,
					);
				}
				assert(
					numberInRange(mc.execute_threshold_tokens.default, 5_000, 2_000_000),
					"execute_threshold_tokens.default must be an integer in 5000..2000000 (fallback for unmatched models)",
				);
			}
			assert(mc.history_budget_percentage === 0.18, "history_budget_percentage must be 0.18");
			// protected_tags is DEPRECATED and ignored upstream (v0.42.x); the
			// managed overlay must not pin it. protected_tokens is a token floor
			// (min 4_000, max 1_000_000). We intentionally omit it so Magic Context
			// derives the default (~16k–64k) from the usable soft cap.
			assert(!("protected_tags" in mc), 'protected_tags is deprecated and must be absent; use protected_tokens if a token floor is needed');
			assert(!("protected_tokens" in mc), "protected_tokens must be omitted so Magic Context derives the default token floor");
			assert(mc.compaction?.enabled === true, "compaction.enabled must be true (Magic Context owns compaction)");
			assert(!("smart_drops" in mc), "smart_drops is deprecated upstream (ignored; content-aware supersession reclaim is always on) and must be absent");
			assert(mc.fail_closed_blocking === true, "fail_closed_blocking must be true (loud inoperability gate; never silently degrade to native compaction)");
			assert(mc.allow_home_project === true, "allow_home_project must be true (home sessions get their own project identity)");
			assert(mc.caveman_text_compression?.enabled === false, "caveman_text_compression.enabled must be false");
			assert(mc.dreamer?.disable === true, "dreamer.disable must be true");
			assert(mc.memory?.enabled === false, "memory.enabled must be false");
			assert(mc.todowrite?.enabled === false, "todowrite.enabled must be false");
			assert(mc.embedding?.provider === "off", 'embedding.provider must be "off"');
			// `historian` is a SEED default (seed-if-missing in install.mjs): the
			// template carries a working model so a cold install has a configured
			// historian, while an existing operator pick is preserved verbatim.
			// Provider/model IDs are environment-specific, so only the shape is
			// asserted here; the exact value is pinned by the smoke suite.
			assert(
				typeof mc.historian?.pi?.model?.model === "string" &&
					mc.historian.pi.model.model.length > 0,
				"historian.pi.model.model must be a non-empty string (seed default)",
			);
			assert(
				mc.historian?.pi?.model?.thinking_level === undefined ||
					typeof mc.historian.pi.model.thinking_level === "string",
				"historian.pi.model.thinking_level must be a string when set",
			);
			assert(
				mc.historian?.pi?.fallback_models === undefined ||
					Array.isArray(mc.historian.pi.fallback_models),
				"historian.pi.fallback_models must be an array when set",
			);
		}
	}

	// Managed @narumitw/pi-plan-mode policy keys. install.mjs seeds only the
	// missing managed keys into an existing operator file (the /plan settings UI
	// rewrites that file at runtime), so the template must stay minimal: seed
	// `defaultPlanTools` and `safeSubcommands`, never operator-owned keys such as
	// `thinkingLevel` / `toggleShortcut` / `defaultPlanExportPath`.
	//
	// The explicit tool list is load-bearing, not cosmetic: Plan mode's automatic
	// policy admits only tools whose sourceInfo.source is "builtin", and an
	// extension that re-registers a built-in name (pi-tool-display
	// registerToolOverrides) rewrites that to its own package, emptying the
	// automatic allowlist. Plan mode then blocks read/bash/grep/find/ls.
	const planModeConfigPath = path.join(
		root,
		"configs",
		"pi-plan-mode",
		"config.json",
	);
	let planModeParseOk = true;
	let planModeConfig;
	try {
		planModeConfig = JSON.parse(
			await fs.readFile(planModeConfigPath, "utf8"),
		);
	} catch (err) {
		planModeParseOk = false;
		if (err && err.code !== "ENOENT") {
			errors.push(
				`configs/pi-plan-mode/config.json: invalid JSON: ${err.message}`,
			);
		}
	}
	if (planModeParseOk) {
		if (
			!planModeConfig ||
			typeof planModeConfig !== "object" ||
			Array.isArray(planModeConfig)
		) {
			errors.push(
				"configs/pi-plan-mode/config.json: must be a JSON object",
			);
		} else {
			const pmPath = "configs/pi-plan-mode/config.json";
			const pmAssert = (cond, msg) => {
				if (!cond) errors.push(`${pmPath}: ${msg}`);
			};
			// The cold-install path writes the WHOLE template while the merge path
			// appends only PLAN_MODE_SEED_KEYS. A new template key that is missing
			// from that list would make the two paths diverge silently (cold install
			// ships it, an existing operator file never gets it), so the template is
			// pinned to exactly the managed keys.
			const managedPlanModeKeys = new Set([
				"defaultPlanTools",
				"safeSubcommands",
			]);
			for (const key of Object.keys(planModeConfig)) {
				pmAssert(
					managedPlanModeKeys.has(key),
					`template must contain only managed keys (unexpected "${key}"); extend PLAN_MODE_SEED_KEYS in scripts/install.mjs if it should seed`,
				);
			}
			const tools = planModeConfig.defaultPlanTools;
			pmAssert(
				Array.isArray(tools) && tools.length > 0,
				"defaultPlanTools must be a non-empty array (an empty list denies every tool)",
			);
			if (Array.isArray(tools)) {
				pmAssert(
					tools.every((n) => typeof n === "string" && n.trim().length > 0),
					"defaultPlanTools entries must be non-empty strings",
				);
				pmAssert(
					new Set(tools).size === tools.length,
					"defaultPlanTools must not contain duplicates",
				);
				// `edit` and `write` are policy-blocked regardless of settings, so
				// listing them only implies a grant the extension will never honor.
				for (const blocked of ["edit", "write", "update_plan"]) {
					pmAssert(
						!tools.includes(blocked),
						`defaultPlanTools must not list "${blocked}" (blocked by Plan policy regardless of settings)`,
					);
				}
				// The seed exists so exploration stays usable under a display-only
				// extension; dropping these would reintroduce the outage.
				for (const required of ["read", "bash", "grep", "find", "ls"]) {
					pmAssert(
						tools.includes(required),
						`defaultPlanTools must include "${required}" (core exploration tool)`,
					);
				}
			}
			const safe = planModeConfig.safeSubcommands;
			if (safe !== undefined) {
				pmAssert(
					safe && typeof safe === "object" && !Array.isArray(safe),
					"safeSubcommands must be an object",
				);
				if (safe && typeof safe === "object" && !Array.isArray(safe)) {
					for (const [command, subcommands] of Object.entries(safe)) {
						pmAssert(
							command.trim().length > 0,
							"safeSubcommands command keys must be non-empty",
						);
						pmAssert(
							Array.isArray(subcommands) &&
								subcommands.every(
									(s) => typeof s === "string" && s.trim().length > 0,
								),
							`safeSubcommands.${command} must be an array of non-empty strings`,
						);
					}
				}
			}
			// Operator-owned keys must never be seeded: /plan settings owns them and
			// a versioned value would silently pin a machine-specific choice.
			for (const operatorOwned of [
				"thinkingLevel",
				"toggleShortcut",
				"defaultPlanExportPath",
				"implementationPlanRetention",
				"defaultImplementationModel",
				"defaultImplementationThinkingLevel",
			]) {
				pmAssert(
					!Object.hasOwn(planModeConfig, operatorOwned),
					`do not seed operator-owned key "${operatorOwned}" (the /plan settings UI owns it)`,
				);
			}
		}
	}

	// Managed global agent settings (packages + portable defaults)

	// Managed global agent settings (packages + portable defaults)
	const agentSettingsPath = path.join(root, "configs", "agent-settings.json");
	try {
		const agentSettings = JSON.parse(
			await fs.readFile(agentSettingsPath, "utf8"),
		);
		if (!agentSettings || typeof agentSettings !== "object") {
			errors.push("configs/agent-settings.json: must be a JSON object");
		} else {
			if (!Array.isArray(agentSettings.packages)) {
				errors.push("configs/agent-settings.json: packages must be an array");
			} else if (agentSettings.packages.length === 0) {
				errors.push("configs/agent-settings.json: packages must not be empty");
			} else {
				for (const [i, entry] of agentSettings.packages.entries()) {
					const ok =
						typeof entry === "string" ||
						(entry &&
							typeof entry === "object" &&
							typeof entry.source === "string");
					if (!ok) {
						errors.push(
							`configs/agent-settings.json: packages[${i}] must be a string or { source } object`,
						);
					}
				}
			}
			// Disallow machine-local keys that should never be versioned here
			for (const banned of [
				"shellPath",
				"defaultTools",
				"lastChangelogVersion",
				"defaultProvider",
				"defaultModel",
				"defaultThinkingLevel",
			]) {
				if (Object.hasOwn(agentSettings, banned)) {
					errors.push(
						`configs/agent-settings.json: do not version machine-local key "${banned}"`,
					);
				}
			}
			// Package-owned per-provider pins: `agentOverridesByProvider.<provider>`
			// keys the `hkx.*` fleet by runtime name. A pin naming an agent that no
			// `agents/*.md` defines is SILENTLY pruned at install time
			// (install.mjs syncHkxSubagentOverrides), so the drift would otherwise
			// be invisible — catch it here instead. Provider blocks also never
			// carry `tools`: a tool list is not provider-specific, so it belongs in
			// the flat `subagents.agentOverrides` map the installer derives.
			const pinnedByProvider = agentSettings.subagents?.agentOverridesByProvider;
			if (pinnedByProvider !== undefined) {
				if (
					!pinnedByProvider ||
					typeof pinnedByProvider !== "object" ||
					Array.isArray(pinnedByProvider)
				) {
					errors.push(
						"configs/agent-settings.json: subagents.agentOverridesByProvider must be an object keyed by provider",
					);
				} else {
					const agentFileNames = new Set(
						(await collectMdFiles(path.join(root, "agents"))).map((p) =>
							path.basename(p, ".md"),
						),
					);
					for (const [provider, map] of Object.entries(pinnedByProvider)) {
						if (!map || typeof map !== "object" || Array.isArray(map)) {
							errors.push(
								`configs/agent-settings.json: subagents.agentOverridesByProvider.${provider} must be an object keyed by agent`,
							);
							continue;
						}
						for (const [agentKey, override] of Object.entries(map)) {
							if (
								agentKey.startsWith("hkx.") &&
								!agentFileNames.has(agentKey.slice("hkx.".length))
							) {
								errors.push(
									`configs/agent-settings.json: subagents.agentOverridesByProvider.${provider}.${agentKey} has no matching agents/${agentKey.slice(4)}.md (the installer would prune it)`,
								);
							}
							if (
								override &&
								typeof override === "object" &&
								Object.hasOwn(override, "tools")
							) {
								errors.push(
									`configs/agent-settings.json: subagents.agentOverridesByProvider.${provider}.${agentKey} must not set tools (a tool list is not provider-specific; use subagents.agentOverrides)`,
								);
							}
						}
					}
				}
			}
			// Managed codemode default: the overlay pins mode "on" so large tool
			// sets stay out of the model's direct tool declarations (deferred
			// exposure via the codemode tool). Permissive check: only validates
			// the mode when the key is present; removing it later is allowed.
			if (
				agentSettings.codemode !== undefined &&
				agentSettings.codemode?.mode !== "on"
			) {
				errors.push(
					'configs/agent-settings.json: codemode.mode must be "on" (managed default)',
				);
			}
			// Managed rewind default: pi-rewind-hook's entry point is the session
			// tree and branching (/fork), so checkpoint footer/status noise stays
			// off. Permissive check: only validates the value when the key is
			// present; removing it later is allowed.
			if (
				agentSettings.rewind !== undefined &&
				agentSettings.rewind?.silentCheckpoints !== true
			) {
				errors.push(
					"configs/agent-settings.json: rewind.silentCheckpoints must be true (managed default)",
				);
			}
			// Complementary compaction ownership: when @cortexkit/pi-magic-context
			// is in the managed package list, Magic Context owns compaction and
			// pi native compaction must be disabled here. The two halves are
			// validated together so an install cannot ship a configuration that
			// double-runs (or double-disables) compaction.
			const packagesList = Array.isArray(agentSettings.packages)
				? agentSettings.packages.map((entry) =>
						typeof entry === "string" ? entry : entry?.source,
				  )
				: [];
			const hasMagicContext = packagesList.some((p) =>
				typeof p === "string" ? p.includes("@cortexkit/pi-magic-context") : false,
			);
			// Complementary install ownership for the notify seed: the overlay
			// targets a third-party extension, so the managed package list must
			// install it. Validated together for the same reason as Magic Context.
			const hasUnipiNotify = packagesList.some((p) =>
				typeof p === "string" ? p.includes("pi-unipi/notify") : false,
			);
			if (!hasUnipiNotify) {
				errors.push(
					'configs/agent-settings.json: packages must include "npm:@pi-unipi/notify" so the one-click install manages the notify extension',
				);
			}
			// Complementary install ownership for the pi-goal seed: same rule as
			// the notify seed — the overlay targets a third-party extension, so
			// the managed package list must install it.
			const hasPiGoal = packagesList.some((p) =>
				typeof p === "string" ? p.includes("@narumitw/pi-goal") : false,
			);
			if (!hasPiGoal) {
				errors.push(
					'configs/agent-settings.json: packages must include "npm:@narumitw/pi-goal" so the one-click install manages the goal extension',
				);
			}
			if (!hasMagicContext) {
				errors.push(
					'configs/agent-settings.json: packages must include "npm:@cortexkit/pi-magic-context" so the one-click install manages Magic Context',
				);
			}
			if (hasMagicContext) {
				// Magic Context owns compaction; pi native compaction is disabled
				// with the exact values the operator pinned. Assert every field so
				// a drift in reserve/keep-recent tokens cannot slip past validate.
				const c = agentSettings.compaction || {};
				if (c.enabled !== false) {
					errors.push(
						"configs/agent-settings.json: compaction.enabled must be false when @cortexkit/pi-magic-context is in packages (Magic Context owns compaction)",
				);
				}
				if (c.reserveTokens !== 65536) {
					errors.push(
						"configs/agent-settings.json: compaction.reserveTokens must be 65536 (Magic Context managed)",
				);
				}
				if (c.keepRecentTokens !== 24000) {
					errors.push(
						"configs/agent-settings.json: compaction.keepRecentTokens must be 24000 (Magic Context managed)",
				);
				}
			} else if (agentSettings.compaction?.enabled === false) {
				errors.push(
					"configs/agent-settings.json: compaction.enabled is false but @cortexkit/pi-magic-context is not in packages; re-enable pi native compaction or add the Magic Context package",
			);
			}
		}
	} catch (err) {
		if (err && err.code !== "ENOENT") {
			errors.push(`configs/agent-settings.json: invalid JSON: ${err.message}`);
		}
	}

	// agents
	const agentFiles = await collectMdFiles(path.join(root, "agents"));
	const agentNames = new Set();
	for (const filePath of agentFiles) {
		const relativePath = path.relative(root, filePath);
		const text = await fs.readFile(filePath, "utf8");
		errors.push(
			...requireFrontmatter(relativePath, text, [
				"name",
				"description",
				"acceptanceRole",
				"tools",
			]),
		);

		const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
		if (!match) continue;
		const frontmatter = match[1];
		const name = frontmatterField(frontmatter, "name")?.value;
		const expected = path.basename(filePath, ".md");
		if (name && name !== expected) {
			errors.push(
				`${relativePath}: agent name in frontmatter must be ${expected}`,
			);
		}
		if (name) {
			if (agentNames.has(name))
				errors.push(`${relativePath}: duplicate agent name ${name}`);
			agentNames.add(name);
		}

		const pkgName = frontmatterField(frontmatter, "package")?.value;
		if (pkgName && pkgName !== "hkx") {
			errors.push(`${relativePath}: package should be hkx (got ${pkgName})`);
		}

		const acceptanceRole = frontmatterField(
			frontmatter,
			"acceptanceRole",
		)?.value;
		if (
			acceptanceRole &&
			acceptanceRole !== "read-only" &&
			acceptanceRole !== "writer"
		) {
			errors.push(
				`${relativePath}: acceptanceRole must be read-only or writer`,
			);
		}

		const toolsRaw = frontmatterField(frontmatter, "tools")?.value;
		const tools = parseToolsList(toolsRaw);
		if (
			(tools.includes("edit") || tools.includes("write")) &&
			acceptanceRole !== "writer"
		) {
			errors.push(
				`${relativePath}: agents with edit/write tools must declare acceptanceRole: writer`,
			);
		}
		for (const tool of tools) {
			if (!allowedPiTools.has(tool)) {
				errors.push(`${relativePath}: unknown tool ${JSON.stringify(tool)}`);
			}
		}
		// Reject the pre-pi-fff generic `search` alias only.
		// Native `grep`/`find` are allowed as fallback tools, but only when
		// ffgrep/fffind are also declared so agents cannot regress to FFF-less lists.
		if (tools.includes("search")) {
			errors.push(
				`${relativePath}: use ffgrep/fffind instead of search for pi-fff`,
			);
		}
		if (
			(tools.includes("grep") || tools.includes("find")) &&
			!(tools.includes("ffgrep") && tools.includes("fffind"))
		) {
			errors.push(
				`${relativePath}: native grep/find require co-resident ffgrep/fffind`,
			);
		}
		// Reject superseded generic aliases so agents use the managed tool stack.
		if (
			tools.includes("lsp") ||
			tools.includes("ast_grep") ||
			tools.includes("ast_edit")
		) {
			errors.push(
				`${relativePath}: use lsp_diagnostics/lsp_fix and ffgrep/edit instead of legacy lsp/ast aliases`,
			);
		}
		// Extension tools need their provider loaded in the child, not just named.
		const declaredProviders = [
			...parseToolsList(
				frontmatterField(frontmatter, "subagentOnlyExtensions")?.value,
			),
			...parseToolsList(frontmatterField(frontmatter, "extensions")?.value),
		];
		const missingProviders = new Set();
		for (const tool of tools) {
			const provider = extensionToolProviders.get(tool);
			if (provider && !declaredProviders.includes(provider)) {
				missingProviders.add(provider);
			}
		}
		if (missingProviders.size > 0) {
			errors.push(
				`${relativePath}: extension tools require their provider in subagentOnlyExtensions (missing ${[...missingProviders].join(", ")})`,
			);
		}
	}

	// commands (prompt templates) / skills / rules — frontmatter only
	// On disk the directory remains commands/; package.json maps it as pi.prompts.
	//
	// A skill directory is a package: `SKILL.md` is the entry point and any other
	// `.md` under it is an asset (templates, examples, references) that ships with
	// the skill and deliberately has no frontmatter. Only `SKILL.md` is a skill.
	for (const dir of ["commands", "skills", "rules"]) {
		const files = await collectMdFiles(path.join(root, dir));
		for (const filePath of files) {
			if (
				dir === "skills" &&
				path.basename(filePath) !== "SKILL.md" &&
				path.dirname(path.relative(path.join(root, dir), filePath)) !== "."
			) {
				continue;
			}
			const relativePath = path.relative(root, filePath);
			const text = await fs.readFile(filePath, "utf8");
			// skills often use name+description; commands/prompts description; rules description
			errors.push(...requireFrontmatter(relativePath, text, ["description"]));
			// Chains are retired: the agent sequence lives once in the orch engine, so a
			// `backing-chain` field would point at a file that no longer exists.
			if (dir === "skills") {
				const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
				if (frontmatter && frontmatterField(frontmatter[1], "backing-chain")) {
					errors.push(
						`${relativePath}: backing-chain is retired — declare the agent sequence once in skills/orch-pipeline/SKILL.md`,
					);
				}
			}
		}
	}

	// mcp-configs catalog invariants (MF-1 recurrence guard): every ${VAR}
	// reference must match the resolver charset and be paired with requiresEnv;
	// no placeholder literals may ship in catalog values.
	await lintMcpConfigs(errors);

	// Skill cross-references: a `## Related` list item naming a target that does not exist
	// is a reference a reader cannot follow. Added after two such references were found by
	// hand (one pointing at a deferred skill, one at a .js file that is .cjs).
	await lintSkillReferences(errors);

	// Orch skill ownership: the sequence lives in `orch-pipeline` only, and an
	// operation skill may not name an agent that engine does not route.
	await lintOrchSkillSequences(errors);

	if (errors.length) {
		for (const e of errors) console.error(e);
		process.exit(1);
	}
	console.log(
		`validate ok: ${agentFiles.length} agents, package @hkx/pi-workflows (pi + pi-subagents)`,
	);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
