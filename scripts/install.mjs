#!/usr/bin/env node
/**
 * Full-operator package installer for @hkx/pi-workflows.
 *
 * npm entry: npm run install-global
 *
 * MF-6: the .mcp.json -> ~/.pi/agent/mcp.json merge path routes each
 * server through scripts/lib/mcp-resolver.mjs::scanServerForRefusal, the
 * same SSOT used by scripts/apply-mcp-profile.mjs, so the install path
 * cannot silently persist literal ${VAR} or YOUR_*_HERE templates once
 * .mcp.json grows env/headers/args/url.
 *
 * Dual install model:
 * - `pi install git:...` / `pi install npm:...` loads official package resources
 *   declared in package.json (`pi` + `pi-subagents`). That path does NOT run
 *   this script and does not write rules, MCP, GLOBAL_AGENTS, or settings/keybindings overlays.
 * - `npm run install-global` (this file) is the complete operator path: it syncs
 *   every surface into ~/.pi/agent, including overlays that pi package install
 *   cannot express.
 *
 * Syncs package surfaces into ~/.pi/agent for pi / pi-subagents discovery:
 * - agents/*.md              -> ~/.pi/agent/agents/hkx/*.md   (runtime: hkx.<name>)
 * - commands/ skills/ rules/ -> ~/.pi/agent/{commands,prompts,skills,rules}/
 *   (commands/ is also linked into prompts/ for current pi slash discovery)
 * - package.json pi.extensions -> ~/.pi/agent/extensions/
 * - configs/agent-settings.json
 *                            -> deep-merge into ~/.pi/agent/settings.json
 *                              (managed keys: packages, portable defaults;
 *                               `subagents.agentOverrides` for this package's
 *                               own `hkx.*` agents is refreshed from their
 *                               frontmatter — plus win32 bash->powershell — so
 *                               a removed tool cannot linger and break runs,
 *                               and retired `hkx.*` keys are pruned)
 * - configs/keybindings.json -> merge managed actions into
 *                              ~/.pi/agent/keybindings.json
 *                              (preserve non-managed operator bindings)
 * - configs/pi-lsp/pi-lsp.json
 *                            -> ~/.pi/agent/pi-lsp.json (managed LSP routes)
 * - GLOBAL_AGENTS.md         -> ~/.pi/agent/AGENTS.md
 * - APPEND_SYSTEM.md         -> ~/.pi/agent/APPEND_SYSTEM.md
 * - .mcp.json                -> safe-merge into ~/.pi/agent/mcp.json
 *                              (hard-fail on corrupt dest; preserve env/headers;
 *                               backup before write; never wipe user tokens)
 * - mcp-configs/             -> ~/.pi/agent/hkx-pi-workflows/mcp-configs/ (reference)
 * - scripts/apply-mcp-profile.mjs + scripts/lib/mcp-resolver.mjs
 *                            -> ~/.pi/agent/hkx-pi-workflows/scripts/
 *                              (C1: resolver is a hard dependency of the helper)
 * - then: pi update --extensions (install/update packages listed in settings)
 * - configs/pi-permission-system/config.json
 *                            -> ~/.pi/agent/extensions/pi-permission-system/config.json
 *                              (after package update; creates the extension dir if missing)
 * - configs/hkx-hookify/hookify.*.md
 *                            -> ~/.pi/agent/hookify/hookify.*.md
 *                              (managed pattern/body; preserves operator `enabled`;
 *                               backs up before refresh; never removes other rules)
 * - configs/rpiv-advisor/advisor.json
 *                            -> ~/.config/rpiv-advisor/advisor.json
 *                              (or $XDG_CONFIG_HOME/rpiv-advisor/advisor.json)
 *                              seed-if-missing only: never overwrite /advisor choices
 * - configs/pi-tool-display/config.json
 *                            -> ~/.pi/agent/extensions/pi-tool-display/config.json
 *                              (after package update; seed-if-missing only: the
 *                               extension's /tool-display settings UI rewrites it)
 * - configs/pi-unipi-notify/config.json
 *                            -> ~/.unipi/config/notify/config.json
 *                              (after package update; seed-if-missing only: the
 *                               extension's /unipi:notify-settings overlay and
 *                               /unipi:notify-event command rewrite it, and the
 *                               file later holds gotify/telegram credentials,
 *                               so it is copied 0600 and never symlinked)
 * - configs/pi-goal/pi-goal.json
 *                            -> ~/.pi/agent/pi-goal.json
 *                              (after package update; seed-if-missing only: the
 *                               /goal settings UI rewrites it at runtime; pins
 *                               rpc.enabled false and the documented default
 *                               continuationLimits so an upstream default flip
 *                               cannot silently widen automatic work)
 * - configs/magic-context/magic-context.jsonc
 *                            -> ${XDG_CONFIG_HOME}/cortexkit/magic-context.jsonc
 *                              (or ~/.config/cortexkit/magic-context.jsonc)
 *                              authoritative managed overlay: copied on every
 *                              install (never symlinked); existing destination
 *                              is backed up before write so operator-edited
 *                              values are recoverable. Magic Context owns
 *                              compaction; pi native compaction is disabled
 *                              in configs/agent-settings.json.
 * - configs/pi-plan-mode/config.json
 *                            -> ~/.pi/agent/pi-plan-mode.json
 *                              (after package update; missing-managed-keys
 *                               only: the /plan settings UI rewrites the file
 *                               at runtime, so the operator file is the base
 *                               and only absent `defaultPlanTools` /
 *                               `safeSubcommands` are appended. An explicit
 *                               defaultPlanTools list is what keeps Plan mode
 *                               usable when a display extension re-registers
 *                               built-in tool names.)
 *
 * This is the full operator install path. It does not run migration helpers.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { scanServerForRefusal } from "./lib/mcp-resolver.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const piHome = path.join(os.homedir(), ".pi", "agent");

async function ensureDir(dir) {
	await fs.mkdir(dir, { recursive: true });
}

async function pathExists(p) {
	try {
		await fs.access(p);
		return true;
	} catch {
		return false;
	}
}

/**
 * Remove package-managed symlinks whose repo source no longer exists.
 *
 * Retiring a rule/command/agent/skill deletes its repo file but leaves the
 * `~/.pi/agent/...` symlink behind, because linkOrCopy only ever writes the
 * files the repo still has. A dangling link is not harmless: hkx-rules fails
 * open with a warning, so every session opens with a `cannot read rule ...`
 * notice for a surface that no longer exists.
 *
 * Scope is deliberately narrow so this cannot become a GC pass:
 * - symlinks only (a real file, or a copy-only directory, is never removed —
 *   it may be the only surviving copy);
 * - `readlink()` must succeed, which rules out Windows junctions (those
 *   report the resolved target, not the recorded link text);
 * - the link text must resolve back INTO `srcDir`, so an operator symlink
 *   pointing somewhere else is left alone;
 * - removal happens only when the resolved target is gone (dangling).
 *
 * A directory source that still exists but no longer holds the link basename
 * is therefore NOT pruned — retirement of a single skill folder is not
 * distinguishable from an operator-added local skill.
 */
async function pruneDanglingLinks(srcDir, destDir, { extensions = null } = {}) {
	let entries;
	try {
		entries = await fs.readdir(destDir);
	} catch {
		// Nothing installed yet (cold install) — nothing to prune.
		return [];
	}

	const srcRoot = path.resolve(srcDir) + path.sep;
	const pruned = [];
	for (const entry of entries) {
		if (extensions && !extensions.some((ext) => entry.endsWith(ext))) continue;
		const dest = path.join(destDir, entry);
		let stats;
		try {
			stats = await fs.lstat(dest);
		} catch {
			continue;
		}
		if (!stats.isSymbolicLink()) continue;

		let linkText;
		try {
			linkText = await fs.readlink(dest);
		} catch {
			// Junction or unreadable link metadata: not package-owned, skip.
			continue;
		}
		const target = path.resolve(path.dirname(dest), linkText);
		if (!target.startsWith(srcRoot)) continue;
		if (await pathExists(target)) continue;

		try {
			await fs.unlink(dest);
			pruned.push(entry);
			console.log(`Pruned dangling link: ${dest} -> ${linkText}`);
		} catch (err) {
			console.warn(`Could not prune dangling link ${dest}: ${err.message}`);
		}
	}
	return pruned;
}

async function linkOrCopy(src, dest, { copyOnly = false } = {}) {
	try {
		await fs.rm(dest, { force: true, recursive: true });
	} catch {
		// ignore
	}

	if (copyOnly) {
		await fs.cp(src, dest, { recursive: true });
		console.log(`Copied: ${dest} <- ${src}`);
		return;
	}

	try {
		await fs.symlink(src, dest);
		console.log(`Linked: ${dest} -> ${src}`);
	} catch {
		await fs.cp(src, dest, { recursive: true });
		console.log(`Copied: ${dest} <- ${src}`);
	}
}

/**
 * Merge package MCP defaults into an existing user mcp.json without wiping secrets.
 *
 * Safety rules (P0):
 * - Source parse failure → abort (caller / main exits non-zero).
 * - Destination exists but JSON.parse fails → hard-fail (never rewrite as empty).
 * - Same-name servers: dest env/headers win so install cannot clobber user tokens.
 * - Existing dest file is backed up before write.
 */
function isPlainObject(value) {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function mergeSecretMaps(srcMap, destMap) {
	// Dest keys always win (preserve real tokens). Src only fills missing keys.
	return {
		...(isPlainObject(srcMap) ? srcMap : {}),
		...(isPlainObject(destMap) ? destMap : {}),
	};
}

function mergeServerConfig(destServer, srcServer) {
	if (!isPlainObject(destServer)) {
		return structuredClone(srcServer);
	}
	if (!isPlainObject(srcServer)) {
		return structuredClone(destServer);
	}

	const merged = { ...destServer };
	for (const [key, value] of Object.entries(srcServer)) {
		if (key === "env" || key === "headers") continue;
		// Do not overwrite user-owned fields when dest already set.
		if (merged[key] === undefined) {
			merged[key] = value;
		}
	}

	if (srcServer.env !== undefined || destServer.env !== undefined) {
		merged.env = mergeSecretMaps(srcServer.env, destServer.env);
	}
	if (srcServer.headers !== undefined || destServer.headers !== undefined) {
		merged.headers = mergeSecretMaps(srcServer.headers, destServer.headers);
	}
	return merged;
}

const LEGACY_CONTEXT7_DEFAULT_ARGS = [
	"-y",
	"@upstash/context7-mcp@2.1.4",
];
const MCP_TRANSPORT_KEYS = new Set([
	"command",
	"args",
	"socket",
	"type",
	"url",
	"cwd",
]);

function hasStdioTransport(server) {
	return isPlainObject(server) &&
		(typeof server.command === "string" || typeof server.socket === "string");
}

function hasHttpTransport(server) {
	return isPlainObject(server) && typeof server.url === "string";
}

function isLegacyContext7Default(server) {
	return hasStdioTransport(server) &&
		server.command === "npx" &&
		server.url === undefined &&
		server.socket === undefined &&
		Array.isArray(server.args) &&
		server.args.length === LEGACY_CONTEXT7_DEFAULT_ARGS.length &&
		server.args.every((arg, index) => arg === LEGACY_CONTEXT7_DEFAULT_ARGS[index]);
}

function migrateContext7ToHttp(destServer, srcServer) {
	const migrated = structuredClone(srcServer);
	for (const [key, value] of Object.entries(destServer)) {
		if (MCP_TRANSPORT_KEYS.has(key)) continue;
		if (key === "env" || key === "headers") {
			migrated[key] = mergeSecretMaps(migrated[key], value);
			continue;
		}
		// Preserve operator choices before translating old adapter flags below.
		migrated[key] = structuredClone(value);
	}
	return migrated;
}

const PACKAGE_CONTEXT7_URL = "https://mcp.context7.com/mcp";

function isPackageContext7HttpDefault(server) {
	return isPlainObject(server) && server.url === PACKAGE_CONTEXT7_URL &&
		server.protocolVersion === "auto" &&
		server.lifecycle === "lazy" &&
		typeof server.directTools === "boolean";
}

function migrateContext7NativeOptions(previous, merged, legacyStdio = false) {
	if (!isPlainObject(previous)) return merged;
	// Only reinterpret the old package default, never an operator's custom
	// endpoint. The known legacy stdio default is handled by the caller.
	if (!legacyStdio && !isPackageContext7HttpDefault(previous)) return merged;

	const next = { ...merged };
	if (previous.directTools === false && previous.exposure === undefined) {
		next.exposure = "codemode";
	}
	if (previous.disabled === true && previous.enabled === undefined) {
		next.enabled = false;
	}
	if (previous.protocolVersion === "auto") delete next.protocolVersion;
	if (previous.lifecycle === "lazy") delete next.lifecycle;
	if (typeof previous.directTools === "boolean") delete next.directTools;
	if (typeof previous.disabled === "boolean") delete next.disabled;
	return next;
}

function mergeMcpServers(destServers, srcServers, { sourceLabel, env } = {}) {
	// MF-6: every server that lands in ~/.pi/agent/mcp.json — whether newly
	// added or preserved — must pass the same resolver/placeholder/unresolved
	// guards that apply-mcp-profile enforces, so the install path cannot
	// silently persist literal ${VAR} or YOUR_*_HERE from a future .mcp.json
	// env/args/url/headers edit. scanServerForRefusal throws on unresolved
	// or placeholder, mutates in-place, and returns an allowlist shape.
	// M5: optional `env` is threaded through so tests can pin a frozen env
	// and production can keep the default (process.env) when omitted.
	const dest = isPlainObject(destServers) ? destServers : {};
	const src = isPlainObject(srcServers) ? srcServers : {};
	const out = { ...dest };
	const added = [];
	const preserved = [];
	const migrated = [];
	const transportConflicts = [];

	for (const [name, srcServer] of Object.entries(src)) {
		if (out[name] === undefined) {
			const guardeded = scanServerForRefusal(name, structuredClone(srcServer), {
				sourceLabel,
				env,
			});
			out[name] = guardeded;
			added.push(name);
		} else {
			// M2: for a preserved server, scan ONLY the source-supplied
			// values (those the merge is introducing). The operator's
			// pre-existing dest-owned values (env/headers/args/command/url)
			// are carried over via mergeServerConfig and are not re-checked:
			// they predate this install (possibly from a pre-guard era) and
			// checking them would throw on the operator's own ${VAR} refs,
			// blocking ALL future MCP-config upgrades until they hand-fix
			// their dest file. Dest-owned values stay as the operator wrote
			// them; source-supplied new values pass the refuse guard.
			const scanned = scanServerForRefusal(name, structuredClone(srcServer), {
				sourceLabel,
				env,
			});

			if (name === "context7" && hasHttpTransport(scanned) && hasStdioTransport(out[name])) {
				if (isLegacyContext7Default(out[name])) {
					out[name] = migrateContext7NativeOptions(
						out[name], migrateContext7ToHttp(out[name], scanned), true,
					);
					migrated.push(name);
				} else {
					// A user-managed stdio Context7 must never gain a conflicting URL.
					out[name] = structuredClone(out[name]);
					preserved.push(name);
					transportConflicts.push(name);
				}
			} else {
				// Do not broaden exposure on an operator-owned HTTP Context7,
				// even when it uses the canonical URL but has no old package flags.
				if (name === "context7" && hasHttpTransport(out[name]) &&
					!isPackageContext7HttpDefault(out[name])) {
					out[name] = structuredClone(out[name]);
				} else {
					out[name] = name === "context7"
						? migrateContext7NativeOptions(out[name], mergeServerConfig(out[name], scanned))
						: mergeServerConfig(out[name], scanned);
				}
				preserved.push(name);
			}
		}
	}

	return { servers: out, added, preserved, migrated, transportConflicts };
}

async function mergeMcpConfig(srcPath, destPath, { env } = {}) {
	let srcContent;
	try {
		const rawSrc = await fs.readFile(srcPath, "utf-8");
		srcContent = JSON.parse(rawSrc);
	} catch (err) {
		throw new Error(
			`Failed to read source MCP config ${srcPath}: ${err.message}`,
		);
	}
	if (!isPlainObject(srcContent)) {
		throw new Error(`Source MCP config must be a JSON object: ${srcPath}`);
	}
	if (!isPlainObject(srcContent.mcpServers)) {
		srcContent.mcpServers = {};
	}

	const destExists = await pathExists(destPath);
	let destContent = {
		mcpServers: {},
	};

	if (destExists) {
		let rawDest;
		try {
			rawDest = await fs.readFile(destPath, "utf-8");
		} catch (err) {
			throw new Error(
				`Failed to read destination MCP config ${destPath}: ${err.message}`,
			);
		}
		try {
			destContent = JSON.parse(rawDest);
		} catch (err) {
			// Hard-fail: never rewrite a corrupt user mcp.json as {}.
			throw new Error(
				`Destination MCP config is invalid JSON (${destPath}): ${err.message}. ` +
					"Fix or remove it before re-running install-global (refusing to wipe tokens).",
			);
		}
		if (!isPlainObject(destContent)) {
			throw new Error(
				`Destination MCP config must be a JSON object: ${destPath}`,
			);
		}
		if (!isPlainObject(destContent.mcpServers)) {
			destContent.mcpServers = {};
		}
	}

	const { servers, added, preserved, migrated, transportConflicts } = mergeMcpServers(
		destContent.mcpServers,
		srcContent.mcpServers,
		{ sourceLabel: srcPath, env },
	);
	destContent.mcpServers = servers;

	// M2: back up the existing dest ONLY after the merge scan passes,
	// so a throw from mergeMcpServers does not leave a stale .bak.* file.
	if (destExists) {
		const stamp = new Date().toISOString().replace(/[:.]/g, "-");
		const backupPath = `${destPath}.bak.${stamp}`;
		await fs.copyFile(destPath, backupPath);
		console.log(`Backed up MCP config: ${backupPath}`);
	}

	// Carry optional package-level keys only when dest lacks them.
	for (const key of Object.keys(srcContent)) {
		if (key === "mcpServers") continue;
		if (destContent[key] === undefined) {
			destContent[key] = srcContent[key];
		}
	}
	// Remove only the previous package's proxy default, not other operator keys.
	if (isPlainObject(destContent.settings) && destContent.settings.directTools === false) {
		delete destContent.settings.directTools;
		if (Object.keys(destContent.settings).length === 0) delete destContent.settings;
	}

	await fs.writeFile(destPath, JSON.stringify(destContent, null, 2), "utf-8");
	console.log(`Merged MCP configuration: ${destPath}`);
	console.log(`  added servers: ${added.length ? added.join(", ") : "(none)"}`);
	console.log(
		`  preserved existing (env/headers kept): ${preserved.length ? preserved.join(", ") : "(none)"}`,
	);
	console.log(
		`  migrated package defaults: ${migrated.length ? migrated.join(", ") : "(none)"}`,
	);
	if (transportConflicts.length > 0) {
		console.warn(
			`  kept custom stdio transport (not mixed with HTTP): ${transportConflicts.join(", ")}`,
		);
	}
}

/** Deep-merge objects; arrays are replaced by source (not concatenated). */
function deepMerge(target, source) {
	if (source === null || typeof source !== "object" || Array.isArray(source)) {
		return source;
	}
	const out =
		target && typeof target === "object" && !Array.isArray(target)
			? { ...target }
			: {};
	for (const [key, value] of Object.entries(source)) {
		if (
			value &&
			typeof value === "object" &&
			!Array.isArray(value) &&
			out[key] &&
			typeof out[key] === "object" &&
			!Array.isArray(out[key])
		) {
			out[key] = deepMerge(out[key], value);
		} else {
			out[key] = value;
		}
	}
	return out;
}

/**
 * Machine-local agent settings seeded on Windows installs only, and only when
 * the operator has NOT already set them. These are deliberately NOT versioned
 * in configs/agent-settings.json (validate.mjs rejects shellPath as a
 * managed key): they come from the OS the install runs on, so the repo stays
 * portable while a fresh Windows operator still lands a sensible default
 * shell (PowerShell 7) and a pi-native tool list.
 */
const WINDOWS_AGENT_SETTINGS_DEFAULTS = {
	shellPath: "C:\\Program Files\\PowerShell\\7\\pwsh.exe",
	defaultTools: [
		"read",
		"powershell",
		"edit",
		"write",
		"grep",
		"find",
		"ls",
		"codemode",
		"tool_search",
	],
};

/**
 * Build pi-subagents tool overrides for the installed hkx agent definitions
 * (`~/.pi/agent/agents/hkx/*.md`) by scanning them, not by hard-coding a role
 * name. Each agent keeps its own declared tool set; on win32 the native `bash`
 * shell is replaced by `powershell` (the shell that platform provides). Agents
 * already carrying `powershell` or that do not use a shell are left unchanged.
 * These are machine-local, so they are never versioned in
 * configs/agent-settings.json — they come from the OS the install runs on.
 *
 * The returned keys are the pi-subagents RUNTIME names (`<package>.<name>`, or
 * bare `<name>` when no package frontmatter), because `agentOverrides.<name>`
 * is matched against the agent's runtime name (agents.ts: `agent.name`). For
 * the hkx package that is `hkx.<name>`.
 *
 * Returns `{ runtimeName: { tools: [...] } }` keyed by runtime name.
 */
async function buildSubagentOverrides(agentsDir, options) {
	const platform =
		options?.platform ??
		(typeof process !== "undefined" ? process.platform : undefined);
	const overrides = {};
	let names;
	try {
		names = await fs.readdir(agentsDir);
	} catch (err) {
		// Missing/unreadable agent dir is not a settings failure: nothing to
		// sync. Callers must not treat this as a merge error.
		console.warn(`Skipping subagent overrides (cannot read ${agentsDir}): ${err.message}`);
		return overrides;
	}

	for (const file of names) {
		if (!file.endsWith(".md")) continue;
		let text;
		try {
			text = await fs.readFile(path.join(agentsDir, file), "utf-8");
		} catch {
			continue;
		}
		const localName = parseAgentFrontmatterName(text);
		const rawTools = parseAgentFrontmatterTools(text);
		if (!localName || !rawTools) continue;
		// Runtime name matches how pi-subagents keys agentOverrides:
		// `<package>.<name>` when a package is declared, else bare `<name>`.
		const pkg = parseAgentFrontmatterPackage(text);
		const runtimeName = pkg ? `${pkg}.${localName}` : localName;
		// Swap the native shell for the Windows shell; keep every other tool.
		const tools =
			platform === "win32"
				? rawTools.map((t) => (t === "bash" ? "powershell" : t))
				: [...rawTools];
		overrides[runtimeName] = { tools };
	}
	return overrides;
}

/** Extract the `name` value from an agent frontmatter block, or null. */
function parseAgentFrontmatterName(text) {
	const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
	if (!m) return null;
	const line = /^name:\s*(.*)$/m.exec(m[1]);
	return line ? line[1].trim() : null;
}

/** Extract the `package` namespace value from an agent frontmatter block, or null. */
function parseAgentFrontmatterPackage(text) {
	const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
	if (!m) return null;
	const line = /^package:\s*(.*)$/m.exec(m[1]);
	const value = line ? line[1].trim() : "";
	return value ? value : null;
}

/**
 * Extract the `tools` array from an agent frontmatter block. Accepts a JSON
 * array (`tools: ["read", "edit"]`) or the comma/space-separated YAML form
 * (`tools: read, ffgrep, find`). A JSON-ish entry that fails to parse falls
 * through to the comma/split path (matching validate.mjs parseToolsList) so an
 * agent is never silently skipped. Returns null when tools is absent/blank.
 */
function parseAgentFrontmatterTools(text) {
	const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
	if (!m) return null;
	const line = /^tools:\s*(.*)$/m.exec(m[1]);
	if (!line) return null;
	const raw = line[1].trim();
	if (!raw) return null;
	if (raw.startsWith("[")) {
		try {
			const parsed = JSON.parse(raw);
			if (Array.isArray(parsed)) return parsed.map(String);
		} catch {
			// fall through to the comma/split path below (e.g. [read, grep])
		}
	}
	return raw
		.replace(/[\[\]"]/g, "")
		.split(/,/)
		.map((s) => s.trim())
		.filter(Boolean);
}

/**
 * Sync this package's own subagent tool overrides into a settings object in
 * place. `hkx.*` agent definitions are package-owned: their frontmatter `tools`
 * list is the source of truth, so an override written by an earlier install
 * must not outlive a frontmatter change. A stale entry is not cosmetic —
 * pi-subagents treats `tools` as a strict allowlist for the child, so an
 * override naming a tool the agent can no longer load fails the run outright
 * ("child tools were unavailable: ctx_search").
 *
 * Contract:
 * - A scanned `hkx.*` agent refreshes `agentOverrides[key].tools` to the
 *   derived list; other keys inside that entry (operator fields) are kept.
 * - A new `hkx.*` entry is created only on win32, where the `bash` ->
 *   `powershell` swap makes the entry load-bearing. Elsewhere the frontmatter
 *   list already works, so no redundant mirror is written.
 * - A `hkx.*` entry whose agent definition is gone is deleted (retired agent).
 * - The same retirement prune runs over `agentOverridesByProvider.<provider>`,
 *   where per-role model/thinking pins live: a pinned `hkx.*` key outliving its
 *   agent definition is the same class of stale package-owned entry, and
 *   `deepMerge` never deletes a dest-only key, so nothing else would clear it.
 *   An emptied provider map is dropped rather than left as a `{}` scaffold.
 *   Tools are NOT written there — a tool list is not provider-specific.
 * - Non-`hkx.` keys (other packages, operator-only agents) are never touched,
 *   a malformed provider map is left for pi-subagents to report, and an
 *   empty/failed agent scan touches nothing at all.
 */
function syncHkxSubagentOverrides(target, overrides, options) {
	const platform =
		options?.platform ??
		(typeof process !== "undefined" ? process.platform : undefined);
	// Nothing derived from the agent dir -> leave subagents untouched (no
	// empty agentOverrides scaffold on a blank dest, no pruning on a scan miss).
	const entries = Object.entries(overrides || {});
	if (entries.length === 0) return;

	const sub = target.subagents;
	const subagents = isPlainObject(sub) ? sub : {};
	const agentOverrides = isPlainObject(subagents.agentOverrides)
		? subagents.agentOverrides
		: {};
	// Provider-scoped pins (model/thinking) are pruned but never written: a tool
	// list does not depend on the provider, so it belongs in the flat map above.
	const providerMaps = isPlainObject(subagents.agentOverridesByProvider)
		? subagents.agentOverridesByProvider
		: null;
	// Only real mutations set this; an untouched settings object must not gain an
	// empty `subagents.agentOverrides` scaffold on a platform that seeds nothing.
	let changed = false;

	for (const [agentName, override] of entries) {
		if (isPlainObject(agentOverrides[agentName])) {
			agentOverrides[agentName].tools = [...override.tools];
			changed = true;
			continue;
		}
		if (platform === "win32") {
			agentOverrides[agentName] = {
				tools: [...override.tools],
			};
			changed = true;
		}
	}

	// Retired agents: this package owns the `hkx.` namespace, so a key without a
	// matching definition would otherwise break every future run of that name.
	for (const agentName of Object.keys(agentOverrides)) {
		if (!agentName.startsWith("hkx.")) continue;
		if (agentName in overrides) continue;
		delete agentOverrides[agentName];
		changed = true;
	}

	// Same retirement prune for the provider-scoped pins. deepMerge only ever
	// overlays managed keys, so a removed `hkx.*` role would keep its model pin
	// in the operator's settings forever without this.
	for (const [provider, map] of Object.entries(providerMaps ?? {})) {
		// A malformed map is pi-subagents' error to report, not ours to repair.
		if (!isPlainObject(map)) continue;
		for (const agentName of Object.keys(map)) {
			if (!agentName.startsWith("hkx.")) continue;
			if (agentName in overrides) continue;
			delete map[agentName];
			changed = true;
		}
		if (Object.keys(map).length === 0) {
			// An empty provider map carries no pin at all; drop it instead of
			// leaving a `{}` behind in the operator's settings.
			delete providerMaps[provider];
			changed = true;
		}
	}

	if (!changed) return;
	if (Object.keys(agentOverrides).length > 0) {
		subagents.agentOverrides = agentOverrides;
	} else {
		// Every entry was a retired agent we just pruned: no empty scaffold.
		delete subagents.agentOverrides;
	}
	if (providerMaps) {
		if (Object.keys(providerMaps).length > 0) {
			subagents.agentOverridesByProvider = providerMaps;
		} else {
			delete subagents.agentOverridesByProvider;
		}
	}
	target.subagents = subagents;
}

/**
 * Merge managed agent settings into ~/.pi/agent/settings.json.
 * Managed keys from configs/agent-settings.json overwrite local values.
 * packages is replaced by the managed list (authoritative), not unioned.
 * Machine-local keys (shellPath, defaultProvider, …) are preserved when absent from source.
 *
 * Optional `options.platform` (defaults to process.platform when available)
 * lets tests pin a fixed platform via vm without a global `process`. These are
 * machine-local keys, so a Windows default is seeded ONLY when the operator has
 * not already set it (seed-if-missing, same contract as the rpiv-advisor and
 * pi-tool-display overlays).
 *
 * Optional `options.agentsDir` points at the installed hkx agent directory;
 * when it is set, per-agent `subagents.agentOverrides` tool lists are derived
 * from those agent definitions and synced under
 * `subagents.agentOverrides.<name>.tools` (see syncHkxSubagentOverrides: this
 * package's own agents are refreshed on every install, new entries are only
 * created on win32 where they carry the bash -> powershell swap, and retired
 * `hkx.*` keys are pruned). Tests pass a temp agent dir; the install path
 * passes the hkx dir.
 *
 * Returns `true` on success, `false` on a read/parse failure. The caller must
 * push a label into failed[] on `false` so the install path cannot silently
 * claim success while agent settings failed to merge (MF-7).
 */
async function mergeAgentSettings(srcPath, destPath, options) {
	// IMPORTANT: never reference process.platform in a parameter default here.
	// The vm-isolated regression suite loads mergeAgentSettings without a global
	// `process`, so a default parameter would throw ReferenceError on evaluation.
	const platform =
		options?.platform ??
		(typeof process !== "undefined" ? process.platform : undefined);
	let managed;
	try {
		managed = JSON.parse(await fs.readFile(srcPath, "utf-8"));
	} catch (err) {
		console.error(`Failed to read agent settings: ${err.message}`);
		return false;
	}

	let current = {};
	try {
		current = JSON.parse(await fs.readFile(destPath, "utf-8"));
	} catch (err) {
		// M1: only ENOENT (first install) may fall through to {}
		// gracefully. Any other failure (corrupt JSON, EACCES, EISDIR,
		// EPERM, …) must NOT be swallowed — it would be followed by
		// deepMerge({}, managed) → writeFile overwriting the operator's
		// settings with managed-only content, silently wiping
		// machine-local keys (shellPath, defaultProvider, etc.).
		if (err.code !== "ENOENT") {
			console.error(
				`Failed to read existing agent settings (${destPath}): ${err.message}`,
			);
			return false;
		}
		// init empty — dest may not exist yet on first install
	}

	// M1 (silent-failure finding-1): a dest that parses as valid JSON but is
	// NOT a plain object (e.g. `[]`, `null`, `"string"`, `123`, `true`) would
	// be silently re-seeded to {} by deepMerge and then overwritten with
	// managed-only content — wiping the operator's machine-local keys. Mirror
	// the mergeMcpConfig dest guard (scripts/install.mjs:214).
	if (!isPlainObject(current)) {
		console.error(
			`Destination agent settings must be a JSON object (${destPath})`,
		);
		return false;
	}

	const next = deepMerge(current, managed);

	// packages: managed list is authoritative (order preserved)
	if (Array.isArray(managed.packages)) {
		next.packages = managed.packages;
	}

	// Remove settings that this package previously managed but has retired.
	// A plain deep merge cannot delete absent source keys, which would otherwise
	// leave pi-observational-memory options behind after its package is removed.
	for (const retiredKey of ["observational-memory"]) {
		delete next[retiredKey];
	}

	// Windows-only machine-local defaults, seeded only when the operator has
	// not already set them. deepMerge already carries a pre-existing dest
	// shellPath/defaultTools through (they are not managed keys), so this is a
	// documented seed-if-missing fallback, not an overwrite. agentOverrides are
	// synced separately below (package-owned, not seed-if-missing).
	if (platform === "win32") {
		if (next.shellPath === undefined) {
			next.shellPath = WINDOWS_AGENT_SETTINGS_DEFAULTS.shellPath;
		}
		if (next.defaultTools === undefined) {
			next.defaultTools = [...WINDOWS_AGENT_SETTINGS_DEFAULTS.defaultTools];
		}
	}

	// Per-agent tool overrides, derived from the installed hkx agent definitions
	// (bash -> powershell on win32). These are package-owned: refreshing them on
	// every install is what keeps a removed frontmatter tool from breaking the
	// run. Runs on every platform so a stale entry cannot survive an OS switch.
	if (options?.agentsDir) {
		const subagentOverrides = await buildSubagentOverrides(options.agentsDir, {
			platform,
		});
		syncHkxSubagentOverrides(next, subagentOverrides, { platform });
	}

	await fs.writeFile(destPath, `${JSON.stringify(next, null, 2)}\n`, "utf-8");
	const pkgCount = Array.isArray(next.packages) ? next.packages.length : 0;
	console.log(
		`Merged agent settings (${pkgCount} packages, managed keys): ${destPath}`,
	);
	return true;
}

function isValidKeybindingValue(value) {
	if (typeof value === "string") return value.trim().length > 0;
	if (!Array.isArray(value)) return false;
	return value.every(
		(binding) => typeof binding === "string" && binding.trim().length > 0,
	);
}

function validateKeybindingsConfig(config, label) {
	if (!isPlainObject(config)) return `${label} must be a JSON object`;
	for (const [action, value] of Object.entries(config)) {
		if (!isValidKeybindingValue(value)) {
			return `${label}.${action} must be a key string or string array`;
		}
	}
	return null;
}

/** Merge package-managed actions while preserving unrelated operator bindings. */
async function mergeKeybindingsConfig(srcPath, destPath) {
	let managed;
	try {
		managed = JSON.parse(await fs.readFile(srcPath, "utf-8"));
	} catch (err) {
		console.error(`Failed to read keybindings config: ${err.message}`);
		return false;
	}
	const sourceError = validateKeybindingsConfig(managed, "Managed keybindings");
	if (sourceError) {
		console.error(`${sourceError} (${srcPath})`);
		return false;
	}

	let current = {};
	try {
		current = JSON.parse(await fs.readFile(destPath, "utf-8"));
	} catch (err) {
		if (err.code !== "ENOENT") {
			console.error(`Failed to read existing keybindings (${destPath}): ${err.message}`);
			return false;
		}
	}
	const destError = validateKeybindingsConfig(current, "Destination keybindings");
	if (destError) {
		console.error(`${destError} (${destPath})`);
		return false;
	}

	const next = { ...current, ...managed };
	await fs.writeFile(destPath, `${JSON.stringify(next, null, 2)}\n`, "utf-8");
	console.log(
		`Merged keybindings (${Object.keys(managed).length} managed actions): ${destPath}`,
	);
	return true;
}

function getPiUpdateInvocation(platform = process.platform, env = process.env) {
	if (platform === "win32") {
		// npm exposes global CLIs as .cmd shims on Windows. Node cannot execute
		// those shims directly with spawn(), so run this fixed command via cmd.exe.
		return {
			command: env.ComSpec || env.COMSPEC || "cmd.exe",
			args: ["/d", "/c", "pi.cmd update --extensions"],
		};
	}

	return { command: "pi", args: ["update", "--extensions"] };
}

/**
 * Windows-only shell-tool alias seeded into pi-permission-system config. On
 * win32 the native `bash` tool is replaced by `powershell` (see
 * mergeAgentSettings), so the permission system must be told that
 * `powershell` carries shell semantics — otherwise `powershell` calls bypass
 * the bash enforcement stack (command decomposition, wrapper flooring,
 * path/external-directory token gates, and `bash:` rules). The tool's input
 * argument holding the command string is `command`. Never versioned in the
 * source config; it is a machine-local Windows seed.
 */
const WINDOWS_PERMISSION_SHELL_TOOLS = {
	powershell: { commandArgument: "command" },
};

/**
 * Seed Windows shell-tool aliases into a pi-permission-system config object
 * in place, adding each tool ONLY when the operator has not already set it
 * (seed-if-missing). A non-object `shellTools` value is treated as missing
 * (the schema requires an object, so a non-object entry is invalid) and is
 * replaced with a seeded object; missing nested objects are created so a
 * fresh install still lands the defaults.
 */
function seedWindowsPermissionShellTools(config) {
	const shellTools = isPlainObject(config.shellTools)
		? config.shellTools
		: {};
	for (const [tool, mapping] of Object.entries(WINDOWS_PERMISSION_SHELL_TOOLS)) {
		if (!isPlainObject(shellTools[tool])) {
			shellTools[tool] = { ...mapping };
		}
	}
	config.shellTools = shellTools;
}

function runCommand(command, args, options = {}) {
	return new Promise((resolve) => {
		const child = spawn(command, args, {
			stdio: "inherit",
			...options,
		});
		child.on("error", (err) => {
			console.error(`Failed to spawn ${command}: ${err.message}`);
			resolve({ ok: false, code: 1 });
		});
		child.on("close", (code) => {
			resolve({ ok: code === 0, code: code ?? 1 });
		});
	});
}

async function updatePiExtensions() {
	console.log("Updating pi packages (pi update --extensions)...");
	const { command, args } = getPiUpdateInvocation();
	const result = await runCommand(command, args);
	if (!result.ok) {
		console.warn(
			`Warning: pi update --extensions exited with code ${result.code}. Settings were still written; install packages manually if needed.`,
		);
		return false;
	}
	console.log("Pi packages updated successfully.");
	return true;
}

/**
 * Install managed pi-permission-system config overlay.
 * Runs after `pi update --extensions` so a first-time install can create
 * ~/.pi/agent/extensions/pi-permission-system/ when the package did not
 * materialize that path yet (common on cold install).
 *
 * Optional `options.platform` (defaults to process.platform when available)
 * lets tests pin a fixed platform. On win32 the overlay is copied (not
 * symlinked) and seeded with `shellTools.powershell` so the permission system
 * gates the Windows `powershell` shell tool through the same stack as native
 * `bash`; the seed is per-tool seed-if-missing. On other platforms the source
 * is symlinked as before.
 */
async function installPermissionSystemConfig(options) {
	const platform =
		options?.platform ??
		(typeof process !== "undefined" ? process.platform : undefined);
	const permissionConfigSrc = path.join(
		repoRoot,
		"configs",
		"pi-permission-system",
		"config.json",
	);
	if (!(await pathExists(permissionConfigSrc))) {
		console.warn(
			"Skip pi-permission-system config: source missing at",
			permissionConfigSrc,
		);
		return false;
	}

	const permissionExtDir = path.join(
		piHome,
		"extensions",
		"pi-permission-system",
	);
	await ensureDir(permissionExtDir);
	const dest = path.join(permissionExtDir, "config.json");
	// On win32, copy (not symlink) so we can merge the Windows shellTools seed
	// into the target without mutating the cross-platform source file. Other
	// platforms keep the symlink for source-update propagation.
	const copyOnly = platform === "win32";
	await linkOrCopy(permissionConfigSrc, dest, { copyOnly });
	if (copyOnly) {
		let raw;
		try {
			raw = await fs.readFile(dest, "utf-8");
		} catch (err) {
			console.error(
				`Failed to read pi-permission-system config for Windows seed: ${err.message}`,
			);
			return false;
		}
		let config;
		try {
			config = JSON.parse(raw);
		} catch (err) {
			console.error(
				`Failed to parse pi-permission-system config for Windows seed: ${err.message}`,
			);
			return false;
		}
		seedWindowsPermissionShellTools(config);
		await fs.writeFile(dest, `${JSON.stringify(config, null, 2)}\n`, "utf-8");
		console.log("Seeded Windows shellTools.powershell into:", dest);
	}
	return true;
}

/**
 * Read the operator-owned `enabled` state from a Hookify rule. Complete
 * frontmatter is required so install never replaces an unreadable operator
 * file. `enabled` itself is optional for existing rules because Hookify's
 * runtime default is true; managed source rules must declare it explicitly.
 */
function parseHookifyEnabled(raw, label, { requireExplicit = false } = {}) {
	const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
	if (!frontmatter) {
		throw new Error(`${label}: missing complete frontmatter`);
	}
	const enabledEntries = [
		...frontmatter[1].matchAll(/^enabled:\s*(true|false)\s*$/gm),
	];
	if (enabledEntries.length > 1) {
		throw new Error(`${label}: duplicate enabled fields`);
	}
	if (enabledEntries.length === 0) {
		if (requireExplicit) {
			throw new Error(`${label}: missing explicit enabled field`);
		}
		return true;
	}
	return enabledEntries[0][1] === "true";
}

function setHookifyEnabled(raw, enabled) {
	return raw.replace(
		/^(enabled:\s*)(?:true|false)\s*$/m,
		`$1${enabled ? "true" : "false"}`,
	);
}

/**
 * Install package-managed global Hookify rules for Path B.
 *
 * Pattern, event, action, and message body are refreshed from the versioned
 * source on every install. The operator-owned `enabled` value survives so
 * `/hookify-configure` choices are not reset. Existing rules are backed up
 * before refresh; unrelated files in ~/.pi/agent/hookify are never removed.
 * Rules are copied, never symlinked, because the runtime configure command
 * edits them in place and must not mutate the checkout.
 */
async function installHookifyRules(options = {}) {
	const sourceDir =
		options.sourceDir ?? path.join(repoRoot, "configs", "hkx-hookify");
	const agentDir = options.agentDir ?? piHome;
	let entries;
	try {
		entries = await fs.readdir(sourceDir, { withFileTypes: true });
	} catch (err) {
		console.error(`Hookify rule source is unavailable (${sourceDir}): ${err.message}`);
		return false;
	}
	const ruleFiles = entries
		.filter(
			(entry) =>
				entry.isFile() &&
				entry.name.startsWith("hookify.") &&
				entry.name.endsWith(".md"),
		)
		.map((entry) => entry.name)
		.sort();
	if (ruleFiles.length === 0) {
		console.error(`Hookify rule source contains no hookify.*.md files: ${sourceDir}`);
		return false;
	}

	const destDir = path.join(agentDir, "hookify");
	await ensureDir(destDir);
	let ok = true;
	for (const fileName of ruleFiles) {
		const src = path.join(sourceDir, fileName);
		const dest = path.join(destDir, fileName);
		let sourceRaw;
		try {
			sourceRaw = await fs.readFile(src, "utf-8");
			parseHookifyEnabled(sourceRaw, src, { requireExplicit: true });
		} catch (err) {
			console.error(`Managed Hookify rule is invalid (${src}): ${err.message}`);
			ok = false;
			continue;
		}

		let destExists = false;
		try {
			const destStats = await fs.lstat(dest);
			destExists = true;
			if (destStats.isSymbolicLink()) {
				console.error(
					`Existing Hookify rule is a symlink; leaving it unchanged (${dest})`,
				);
				ok = false;
				continue;
			}
		} catch (err) {
			if (err?.code !== "ENOENT") {
				console.error(`Failed to inspect Hookify rule (${dest}): ${err.message}`);
				ok = false;
				continue;
			}
		}

		let managedRaw = sourceRaw;
		if (destExists) {
			let existingRaw;
			try {
				existingRaw = await fs.readFile(dest, "utf-8");
				const enabled = parseHookifyEnabled(existingRaw, dest);
				managedRaw = setHookifyEnabled(sourceRaw, enabled);
			} catch (err) {
				console.error(
					`Existing Hookify rule is invalid; leaving it unchanged (${dest}): ${err.message}`,
				);
				ok = false;
				continue;
			}
			if (existingRaw === managedRaw) {
				console.log(`Hookify rule already current: ${dest}`);
				continue;
			}
			const stamp = new Date().toISOString().replace(/[:.]/g, "-");
			const backupPath = `${dest}.bak.${stamp}`;
			try {
				await fs.copyFile(dest, backupPath);
				console.log(`Backed up Hookify rule: ${backupPath}`);
			} catch (err) {
				console.error(`Failed to back up Hookify rule (${dest}): ${err.message}`);
				ok = false;
				continue;
			}
		}

		try {
			await fs.writeFile(
				dest,
				managedRaw.endsWith("\n") ? managedRaw : `${managedRaw}\n`,
				"utf-8",
			);
			console.log(`Installed managed Hookify rule: ${dest}`);
		} catch (err) {
			console.error(`Failed to install Hookify rule (${dest}): ${err.message}`);
			ok = false;
		}
	}
	return ok;
}

/**
 * Install the managed primary-language routes for @narumitw/pi-lsp.
 * Custom pi-lsp maps replace the upstream catalog, so this source stays
 * explicit and is linked/copied on every full operator installation.
 */
async function installPiLspConfig() {
	const src = path.join(repoRoot, "configs", "pi-lsp", "pi-lsp.json");
	if (!(await pathExists(src))) {
		console.warn("Skip pi-lsp config: source missing at", src);
		return false;
	}

	try {
		const config = JSON.parse(await fs.readFile(src, "utf-8"));
		if (!isPlainObject(config) || Object.keys(config).length === 0) {
			throw new Error("must be a non-empty JSON object");
		}
	} catch (err) {
		console.error(`pi-lsp config is invalid (${src}): ${err.message}`);
		return false;
	}

	await linkOrCopy(src, path.join(piHome, "pi-lsp.json"));
	return true;
}

/**
 * Resolve XDG-aware config dir for rpiv-* overlays.
 * Mirrors @juicesharp/rpiv-config: absolute XDG_CONFIG_HOME or ~/.config.
 */
function resolveXdgConfigDir() {
	const xdg = process.env.XDG_CONFIG_HOME?.trim();
	if (xdg && path.isAbsolute(xdg)) return xdg;
	return path.join(os.homedir(), ".config");
}

/**
 * Seed portable rpiv-advisor template when the operator has no local file yet.
 * Never overwrite ~/.config/rpiv-advisor/advisor.json — that file holds the
 * machine-local modelKey selected via /advisor.
 */
async function installRpivAdvisorConfig() {
	const src = path.join(repoRoot, "configs", "rpiv-advisor", "advisor.json");
	if (!(await pathExists(src))) {
		console.warn("Skip rpiv-advisor config: source missing at", src);
		return false;
	}

	const destDir = path.join(resolveXdgConfigDir(), "rpiv-advisor");
	const dest = path.join(destDir, "advisor.json");
	if (await pathExists(dest)) {
		console.log(`Keep existing rpiv-advisor config (not overwriting): ${dest}`);
		return true;
	}

	await ensureDir(destDir);
	const body = await fs.readFile(src, "utf-8");
	// Validate JSON before writing so we never seed a broken template.
	try {
		JSON.parse(body);
	} catch (err) {
		console.error(
			`rpiv-advisor template is invalid JSON (${src}): ${err.message}`,
		);
		return false;
	}
	await fs.writeFile(dest, body.endsWith("\n") ? body : `${body}\n`, {
		encoding: "utf-8",
		mode: 0o600,
	});
	// writeFile mode is umask-sensitive on some platforms; force 0600.
	await fs.chmod(dest, 0o600);
	console.log(`Seeded rpiv-advisor config: ${dest}`);
	return true;
}

/**
 * Seed the portable pi-tool-display config template when the operator has no
 * local file yet.
 * Never overwrite ~/.pi/agent/extensions/pi-tool-display/config.json — the
 * extension's /tool-display settings UI rewrites that file at runtime, so a
 * symlink or overwrite would clobber operator choices.
 */
async function installPiToolDisplayConfig() {
	const src = path.join(repoRoot, "configs", "pi-tool-display", "config.json");
	if (!(await pathExists(src))) {
		console.warn("Skip pi-tool-display config: source missing at", src);
		return false;
	}

	const destDir = path.join(piHome, "extensions", "pi-tool-display");
	const dest = path.join(destDir, "config.json");
	if (await pathExists(dest)) {
		console.log(
			`Keep existing pi-tool-display config (not overwriting): ${dest}`,
		);
		return true;
	}

	await ensureDir(destDir);
	const body = await fs.readFile(src, "utf-8");
	// Validate JSON before writing so we never seed a broken template.
	try {
		JSON.parse(body);
	} catch (err) {
		console.error(
			`pi-tool-display template is invalid JSON (${src}): ${err.message}`,
		);
		return false;
	}
	await fs.writeFile(dest, body.endsWith("\n") ? body : `${body}\n`, {
		encoding: "utf-8",
	});
	console.log(`Seeded pi-tool-display config: ${dest}`);
	return true;
}

/**
 * Seed the portable @pi-unipi/notify config template when the operator has no
 * local file yet.
 *
 * Never overwrite ~/.unipi/config/notify/config.json — the extension's
 * /unipi:notify-settings overlay and the /unipi:notify-event command rewrite it
 * at runtime, so a symlink or overwrite would clobber operator choices. Same
 * seed-if-missing contract as the pi-tool-display overlay.
 *
 * Path: ~/.unipi/config/notify/config.json (@pi-unipi/core NOTIFY_DIRS.CONFIG
 * with `~` expanded to homedir). Resolved per call, so the HOME-isolated smoke
 * suite exercises the real code path.
 *
 * 0600 is deliberate: gotify/telegram credentials land in this file once the
 * operator enables those platforms. This overlay governs config.json only;
 * ntfy lives in the sibling ntfy.json and stays off unless the operator sets it
 * up through /unipi:notify-set-ntfy.
 */
async function installPiUnipiNotifyConfig() {
	const src = path.join(repoRoot, "configs", "pi-unipi-notify", "config.json");
	if (!(await pathExists(src))) {
		console.warn("Skip pi-unipi-notify config: source missing at", src);
		return false;
	}

	const destDir = path.join(os.homedir(), ".unipi", "config", "notify");
	const dest = path.join(destDir, "config.json");
	if (await pathExists(dest)) {
		console.log(
			`Keep existing pi-unipi-notify config (not overwriting): ${dest}`,
		);
		return true;
	}

	await ensureDir(destDir);
	const body = await fs.readFile(src, "utf-8");
	// Validate JSON before writing so we never seed a broken template.
	try {
		JSON.parse(body);
	} catch (err) {
		console.error(
			`pi-unipi-notify template is invalid JSON (${src}): ${err.message}`,
		);
		return false;
	}
	await fs.writeFile(dest, body.endsWith("\n") ? body : `${body}\n`, {
		encoding: "utf-8",
		mode: 0o600,
	});
	// writeFile mode is umask-sensitive on some platforms; force 0600.
	await fs.chmod(dest, 0o600);
	console.log(`Seeded pi-unipi-notify config: ${dest}`);
	return true;
}

/**
 * Seed the portable @narumitw/pi-goal config template when the operator has no
 * local file yet.
 * Never overwrite ~/.pi/agent/pi-goal.json — the extension's /goal settings UI
 * rewrites that file at runtime, so an overwrite would clobber operator
 * choices. The versioned values are the documented defaults, pinned so an
 * upstream default change cannot silently widen automatic work:
 * - rpc.enabled false (the managed-run RPC has no authentication layer)
 * - continuationLimits.automaticTurns 25 / noProgressTurns 3
 *
 * `options.agentDir` / `options.sourcePath` let tests drive the seed against a
 * temp agent dir without touching the real ~/.pi/agent.
 */
async function installPiGoalConfig(options = {}) {
	const src =
		options.sourcePath ??
		path.join(repoRoot, "configs", "pi-goal", "pi-goal.json");
	if (!(await pathExists(src))) {
		console.warn("Skip pi-goal config: source missing at", src);
		return false;
	}

	const agentDir = options.agentDir ?? piHome;
	const dest = path.join(agentDir, "pi-goal.json");
	if (await pathExists(dest)) {
		console.log(`Keep existing pi-goal config (not overwriting): ${dest}`);
		return true;
	}

	await ensureDir(agentDir);
	const body = await fs.readFile(src, "utf-8");
	// Validate JSON before writing so we never seed a broken template.
	try {
		JSON.parse(body);
	} catch (err) {
		console.error(`pi-goal template is invalid JSON (${src}): ${err.message}`);
		return false;
	}
	await fs.writeFile(dest, body.endsWith("\n") ? body : `${body}\n`, {
		encoding: "utf-8",
	});
	console.log(`Seeded pi-goal config: ${dest}`);
	return true;
}

/**
 * Top-level keys seeded only when the destination lacks them. The template
 * carries a working default (so a cold install gets a usable historian) while
 * an existing operator value wins verbatim, so `npm run install-global` cannot
 * silently undo a historian model pick. Mirrors the rpiv-advisor /
 * pi-tool-display seed-if-missing precedent.
 *
 * Keys the template owns authoritatively (`dreamer`, `memory`, ...) are always
 * overwritten; add a name here only when a key should become overridable.
 */
const MAGIC_CONTEXT_SEED_KEYS = ["historian"];

/**
 * Install the authoritative managed overlay for @cortexkit/pi-magic-context.
 *
 * Unlike rpiv-advisor (seed-if-missing) and pi-tool-display (seed-if-missing),
 * this overlay is the source of truth for Magic Context behavior: it is backed
 * up before write (timestamped `.bak.*` sibling, same scheme as mergeMcpConfig)
 * and then written on every install, so re-running `npm run install-global`
 * keeps the operator on the package-managed settings. Exceptions:
 *
 * - keys listed in MAGIC_CONTEXT_SEED_KEYS are seed-if-missing: the template
 *   default is written only when the destination lacks the key, and an
 *   existing operator value is carried over verbatim;
 * - every other drifted value survives through the backup sibling.
 *
 * Seed keys keep their template position, so the merged object is
 * deterministic rather than operator-order dependent.
 *
 * A destination that cannot be read as a JSON object fails closed (mirrors
 * mergeMcpConfig): a corrupt operator file is never replaced silently.
 *
 * Path: ${XDG_CONFIG_HOME}/cortexkit/magic-context.jsonc (or ~/.config/...).
 * Never symlinked: a runtime config symlinked at the repo would let plugin
 * edits mutate the checkout. Magic Context owns compaction; pi native
 * compaction is disabled in configs/agent-settings.json.
 *
 * The source is plain JSON (despite the .jsonc extension) so JSON.parse is
 * sufficient. Returns true on success, false on a read/parse/write failure.
 */
async function installMagicContextConfig() {
	const src = path.join(
		repoRoot,
		"configs",
		"magic-context",
		"magic-context.jsonc",
	);
	if (!(await pathExists(src))) {
		console.warn("Skip magic-context config: source missing at", src);
		return false;
	}

	let templateRaw;
	try {
		templateRaw = await fs.readFile(src, "utf-8");
	} catch (err) {
		console.error(`Failed to read magic-context template: ${err.message}`);
		return false;
	}
	// Validate JSON before writing so we never ship a broken overlay. The
	// template is plain JSON; a future JSONC comment would need a stripper.
	let templateObj;
	try {
		templateObj = JSON.parse(templateRaw);
	} catch (err) {
		console.error(
			`magic-context template is invalid JSON (${src}): ${err.message}`,
		);
		return false;
	}
	if (!isPlainObject(templateObj)) {
		console.error(`magic-context template must be a JSON object: ${src}`);
		return false;
	}

	const destDir = path.join(resolveXdgConfigDir(), "cortexkit");
	await ensureDir(destDir);
	const dest = path.join(destDir, "magic-context.jsonc");

	const destExists = await pathExists(dest);
	const preservedKeys = [];
	const seededKeys = [];
	if (destExists) {
		let destObj;
		try {
			destObj = JSON.parse(await fs.readFile(dest, "utf-8"));
		} catch (err) {
			// Hard-fail: never replace an operator file we cannot read.
			console.error(
				`Destination magic-context config is invalid JSON (${dest}): ${err.message}. ` +
					"Fix or remove it before re-running install-global (refusing to drop operator settings).",
			);
			return false;
		}
		if (!isPlainObject(destObj)) {
			console.error(
				`Destination magic-context config must be a JSON object: ${dest}`,
			);
			return false;
		}
		for (const key of MAGIC_CONTEXT_SEED_KEYS) {
			if (!Object.hasOwn(templateObj, key)) continue;
			if (Object.hasOwn(destObj, key)) {
				templateObj[key] = destObj[key];
				preservedKeys.push(key);
			} else {
				seededKeys.push(key);
			}
		}
	} else {
		for (const key of MAGIC_CONTEXT_SEED_KEYS) {
			if (Object.hasOwn(templateObj, key)) seededKeys.push(key);
		}
	}
	const body = `${JSON.stringify(templateObj, null, 2)}\n`;

	// Back up the existing destination before the authoritative write, so
	// operator-edited values are recoverable. Mirrors the mergeMcpConfig
	// backup, and runs only after the destination scan above has succeeded.
	if (destExists) {
		const stamp = new Date().toISOString().replace(/[:.]/g, "-");
		const backupPath = `${dest}.bak.${stamp}`;
		try {
			await fs.copyFile(dest, backupPath);
			console.log(`Backed up magic-context config: ${backupPath}`);
		} catch (err) {
			console.error(
				`Failed to back up existing magic-context config (${dest}): ${err.message}`,
			);
			return false;
		}
	}

	try {
		await fs.writeFile(dest, body, {
			encoding: "utf-8",
			mode: 0o600,
		});
		// writeFile mode is umask-sensitive on some platforms; force 0600 so a
		// runtime config holding behavior flags does not end up world-readable.
		await fs.chmod(dest, 0o600);
	} catch (err) {
		console.error(`Failed to write magic-context config (${dest}): ${err.message}`);
		return false;
	}
	if (preservedKeys.length > 0) {
		console.log(
			`Preserved operator-owned magic-context keys: ${preservedKeys.join(", ")}`,
		);
	}
	if (seededKeys.length > 0) {
		console.log(
			`Seeded magic-context defaults (no operator value present): ${seededKeys.join(", ")}`,
		);
	}
	console.log(`Installed managed magic-context config: ${dest}`);
	return true;
}

/**
 * Managed top-level keys for @narumitw/pi-plan-mode.
 *
 * Each is seeded only when the destination lacks it; an existing operator
 * value is carried over verbatim. Every other key (notably `thinkingLevel`,
 * `toggleShortcut`, `defaultPlanExportPath`, `implementationPlanRetention`,
 * and the implementation-model defaults) stays entirely operator-owned: it is
 * never seeded and never rewritten.
 *
 * Why this file needs a managed default at all: Pi tool registration is a
 * name-keyed Map, so an extension that re-registers a built-in name replaces
 * it and rewrites `sourceInfo.source` from "builtin" to its own package. Plan
 * mode's automatic policy admits only tools whose source is "builtin"
 * (`defaultPlanModeToolNames` -> `isBuiltinTool`), so a display-only extension
 * such as pi-tool-display (registerToolOverrides) silently empties the
 * automatic allowlist and Plan mode blocks every exploration tool. An explicit
 * `defaultPlanTools` list bypasses that filter (`unique(configuredNames)`).
 *
 * `safeSubcommands` cannot rescue constructs Plan mode rejects before the
 * per-command policy runs: redirects (`2>/dev/null`, `>`), command
 * substitution, and bare glob metacharacters (`*`, `?`, `[`, `{`) fail in
 * `splitShellSegments`/`hasShellExpansion`. Quoting a glob makes it safe.
 * `cd` is not in READ_ONLY_COMMANDS, so it needs a literal prefix here; it is
 * deliberately not seeded because that would pin an absolute machine path.
 *
 * A destination that cannot be read as a JSON object fails closed (mirrors
 * mergeMcpConfig / installMagicContextConfig): a corrupt operator file is
 * never replaced silently.
 *
 * `options.agentDir` / `options.sourcePath` let tests drive the seed against a
 * temp agent dir without touching the real ~/.pi/agent.
 */
const PLAN_MODE_SEED_KEYS = ["defaultPlanTools", "safeSubcommands"];

async function installPlanModeConfig(options = {}) {
	const src =
		options.sourcePath ??
		path.join(repoRoot, "configs", "pi-plan-mode", "config.json");
	if (!(await pathExists(src))) {
		console.warn("Skip pi-plan-mode config: source missing at", src);
		return false;
	}

	let templateRaw;
	try {
		templateRaw = await fs.readFile(src, "utf-8");
	} catch (err) {
		console.error(`Failed to read pi-plan-mode template: ${err.message}`);
		return false;
	}
	let templateObj;
	try {
		templateObj = JSON.parse(templateRaw);
	} catch (err) {
		console.error(
			`pi-plan-mode template is invalid JSON (${src}): ${err.message}`,
		);
		return false;
	}
	if (!isPlainObject(templateObj)) {
		console.error(`pi-plan-mode template must be a JSON object: ${src}`);
		return false;
	}

	const agentDir = options.agentDir ?? piHome;
	const dest = path.join(agentDir, "pi-plan-mode.json");

	const destExists = await pathExists(dest);
	const seededKeys = [];
	if (destExists) {
		let destObj;
		try {
			destObj = JSON.parse(await fs.readFile(dest, "utf-8"));
		} catch (err) {
			// Hard-fail: never replace an operator file we cannot read.
			console.error(
				`Destination pi-plan-mode config is invalid JSON (${dest}): ${err.message}. ` +
					"Fix or remove it before re-running install-global (refusing to drop operator settings).",
			);
			return false;
		}
		if (!isPlainObject(destObj)) {
			console.error(
				`Destination pi-plan-mode config must be a JSON object: ${dest}`,
			);
			return false;
		}
		// Operator file is the base: its keys, its order, its values. Managed
		// keys are appended only when absent, so /plan settings edits and any
		// unrelated operator key survive untouched.
		let changed = false;
		for (const key of PLAN_MODE_SEED_KEYS) {
			if (!Object.hasOwn(templateObj, key)) continue;
			if (Object.hasOwn(destObj, key)) continue;
			destObj[key] = templateObj[key];
			seededKeys.push(key);
			changed = true;
		}
		if (!changed) {
			console.log(`Keep existing pi-plan-mode config (managed keys present): ${dest}`);
			return true;
		}
		await fs.writeFile(dest, `${JSON.stringify(destObj, null, 2)}\n`, {
			encoding: "utf-8",
		});
		console.log(
			`Seeded pi-plan-mode managed keys (no operator value present): ${seededKeys.join(", ")}`,
		);
		return true;
	}

	await ensureDir(agentDir);
	for (const key of PLAN_MODE_SEED_KEYS) {
		if (Object.hasOwn(templateObj, key)) seededKeys.push(key);
	}
	await fs.writeFile(dest, `${JSON.stringify(templateObj, null, 2)}\n`, {
		encoding: "utf-8",
	});
	console.log(`Seeded pi-plan-mode config: ${dest}`);
	return true;
}

async function main() {
	console.log(`Installing Pi Workflows globally to ${piHome}...`);
	const packageAssetRoot = path.join(piHome, "hkx-pi-workflows");
	const failed = [];

	await ensureDir(path.join(piHome, "extensions"));
	await ensureDir(path.join(piHome, "commands"));
	await ensureDir(path.join(piHome, "prompts"));
	await ensureDir(path.join(piHome, "skills"));
	await ensureDir(path.join(piHome, "rules"));
	await ensureDir(path.join(piHome, "agents", "hkx"));
	await ensureDir(path.join(packageAssetRoot, "scripts"));

	let pkg = {};
	try {
		pkg = JSON.parse(
			await fs.readFile(path.join(repoRoot, "package.json"), "utf-8"),
		);
	} catch (err) {
		console.warn("Could not parse package.json:", err.message);
	}

	// Extensions (same set as package.json pi.extensions)
	const extensions = pkg.pi?.extensions ?? [];
	for (const ext of extensions) {
		const srcPath = path.resolve(repoRoot, ext);
		if (!(await pathExists(srcPath))) {
			console.warn(`Skip missing extension: ${ext}`);
			continue;
		}
		await linkOrCopy(
			srcPath,
			path.join(piHome, "extensions", path.basename(ext)),
		);
	}

	// Commands / prompt templates
	// Repo keeps commands/ on disk; package.json maps it as pi.prompts for
	// `pi install`. Global install links into both commands/ and prompts/ so
	// slash discovery works on current pi (prompts/) and any residual tools
	// still looking at commands/.
	const commandsDir = path.join(repoRoot, "commands");
	if (await pathExists(commandsDir)) {
		// Both destination dirs also hold package/operator prompts that this
		// package does not own; pruneDanglingLinks only touches links that
		// resolve back into repoRoot/commands.
		const cmdExtensions = [".md"];
		await pruneDanglingLinks(commandsDir, path.join(piHome, "commands"), {
			extensions: cmdExtensions,
		});
		await pruneDanglingLinks(commandsDir, path.join(piHome, "prompts"), {
			extensions: cmdExtensions,
		});
		for (const cmd of await fs.readdir(commandsDir)) {
			if (cmd.endsWith(".md")) {
				const src = path.join(commandsDir, cmd);
				await linkOrCopy(src, path.join(piHome, "commands", cmd));
				await linkOrCopy(src, path.join(piHome, "prompts", cmd));
			}
		}
	}

	// Rules
	// Prune retired rules first: a rule deleted from the repo leaves a dangling
	// symlink here, and hkx-rules would then warn on every session start.
	const rulesDir = path.join(repoRoot, "rules");
	if (await pathExists(rulesDir)) {
		await pruneDanglingLinks(rulesDir, path.join(piHome, "rules"), {
			extensions: [".md", ".mdc"],
		});
		for (const rule of await fs.readdir(rulesDir)) {
			if (rule.endsWith(".md") || rule.endsWith(".mdc")) {
				await linkOrCopy(
					path.join(rulesDir, rule),
					path.join(piHome, "rules", rule),
				);
			}
		}
	}

	// Skills
	const skillsDir = path.join(repoRoot, "skills");
	if (await pathExists(skillsDir)) {
		await pruneDanglingLinks(skillsDir, path.join(piHome, "skills"));
		for (const skill of await fs.readdir(skillsDir)) {
			const skillPath = path.join(skillsDir, skill);
			const stat = await fs.stat(skillPath);
			if (stat.isDirectory()) {
				await linkOrCopy(skillPath, path.join(piHome, "skills", skill));
			}
		}
	}

	// Agents under agents/hkx so package: hkx is discoverable and namespaced
	const agentsDir = path.join(repoRoot, "agents");
	if (await pathExists(agentsDir)) {
		await pruneDanglingLinks(agentsDir, path.join(piHome, "agents", "hkx"), {
			extensions: [".md"],
		});
		for (const agent of await fs.readdir(agentsDir)) {
			if (agent.endsWith(".md")) {
				await linkOrCopy(
					path.join(agentsDir, agent),
					path.join(piHome, "agents", "hkx", agent),
				);
			}
		}
	}

	// Chains are retired: pi-subagents removed durable chain definitions, so this
	// package no longer ships chains/ or declares pi-subagents.chains. Prune the
	// links a previous install left behind; nothing is linked back in.
	await pruneDanglingLinks(
		path.join(repoRoot, "chains"),
		path.join(piHome, "chains"),
		{ extensions: [".chain.json", ".chain.md"] },
	);

	// MCP
	const mcpSrc = path.join(repoRoot, ".mcp.json");
	if (await pathExists(mcpSrc)) {
		try {
			await mergeMcpConfig(mcpSrc, path.join(piHome, "mcp.json"));
		} catch (err) {
			failed.push("merge mcp config");
			console.error(`MCP merge failed: ${err.message}`);
			console.error(
				"Resolve the error above before relying on ~/.pi/agent/mcp.json. Tokens were not modified.",
			);
		}
	}

	// Managed global agent settings (packages + portable defaults)
	const agentSettingsSrc = path.join(
		repoRoot,
		"configs",
		"agent-settings.json",
	);
	if (await pathExists(agentSettingsSrc)) {
		const agentSettingsOk = await mergeAgentSettings(
			agentSettingsSrc,
			path.join(piHome, "settings.json"),
			// Windows per-agent subagent overrides are derived from the hkx
			// agents that were just installed into ~/.pi/agent/agents/hkx.
			{ agentsDir: path.join(piHome, "agents", "hkx") },
		);
		if (!agentSettingsOk) {
			failed.push("merge agent settings");
			console.error(
				"Agent settings merge failed. Managed settings from configs/agent-settings.json were NOT applied.",
			);
		}
	} else {
		console.warn("Skip agent settings: configs/agent-settings.json not found");
	}

	// Managed global keybindings. Package actions overwrite their previous values;
	// unrelated operator actions remain untouched.
	const keybindingsSrc = path.join(repoRoot, "configs", "keybindings.json");
	if (await pathExists(keybindingsSrc)) {
		const keybindingsOk = await mergeKeybindingsConfig(
			keybindingsSrc,
			path.join(piHome, "keybindings.json"),
		);
		if (!keybindingsOk) failed.push("merge keybindings");
	} else {
		console.error("Missing managed keybindings: configs/keybindings.json");
		failed.push("merge keybindings");
	}

	// System / agent guidance files
	const appendSrc = path.join(repoRoot, "APPEND_SYSTEM.md");
	if (await pathExists(appendSrc)) {
		await linkOrCopy(appendSrc, path.join(piHome, "APPEND_SYSTEM.md"));
	}
	const globalAgentsSrc = path.join(repoRoot, "GLOBAL_AGENTS.md");
	if (await pathExists(globalAgentsSrc)) {
		await linkOrCopy(globalAgentsSrc, path.join(piHome, "AGENTS.md"));
	}

	// MCP templates + helper
	// mcp-configs is copied (not symlinked) so editing the installed copy
	// does not accidentally propagate local edits back into the repo tree.
	const mcpConfigs = path.join(repoRoot, "mcp-configs");
	if (await pathExists(mcpConfigs)) {
		await linkOrCopy(mcpConfigs, path.join(packageAssetRoot, "mcp-configs"), {
			copyOnly: true,
		});
	}
	// C1: apply-mcp-profile.mjs imports ./lib/mcp-resolver.mjs (MF-6 SSOT).
	// Installing the helper alone leaves the installed copy with
	// ERR_MODULE_NOT_FOUND. Always ship the resolver next to it under
	// packageAssetRoot/scripts/lib/.
	const applyProfile = path.join(repoRoot, "scripts", "apply-mcp-profile.mjs");
	const mcpResolver = path.join(repoRoot, "scripts", "lib", "mcp-resolver.mjs");
	if (await pathExists(applyProfile)) {
		await linkOrCopy(
			applyProfile,
			path.join(packageAssetRoot, "scripts", "apply-mcp-profile.mjs"),
		);
		if (await pathExists(mcpResolver)) {
			await ensureDir(path.join(packageAssetRoot, "scripts", "lib"));
			await linkOrCopy(
				mcpResolver,
				path.join(packageAssetRoot, "scripts", "lib", "mcp-resolver.mjs"),
			);
		} else {
			console.error(
				`Missing shared resolver at ${mcpResolver}; installed apply-mcp-profile would fail to import.`,
			);
			failed.push("install apply-mcp-profile resolver");
		}
	}

	// Instinct evolve CLI (Phase 1): ship tree so /evolve works after install-global.
	// Callers: commands/evolve.md, commands/instinct-status.md
	// Auth: user "开工" Phase 1; plan docs/instinct-evolve-plan.md
	// Verify: npm test; path exists under ~/.pi/agent/hkx-pi-workflows/scripts/instinct/
	const instinctSrc = path.join(repoRoot, "scripts", "instinct");
	if (await pathExists(instinctSrc)) {
		await linkOrCopy(
			instinctSrc,
			path.join(packageAssetRoot, "scripts", "instinct"),
			{
				copyOnly: true,
			},
		);
	}

	// Plan Canvas CLI: local browser review for .pi/plans artifacts.
	// Callers: commands/hkx-plan-canvas.md, skills/plan-canvas
	const planCanvasCli = path.join(repoRoot, "scripts", "plan-canvas.cjs");
	const planCanvasLib = path.join(repoRoot, "scripts", "lib", "plan-canvas");
	const loopbackGuard = path.join(
		repoRoot,
		"scripts",
		"lib",
		"loopback-guard.cjs",
	);
	if (await pathExists(planCanvasCli)) {
		await linkOrCopy(
			planCanvasCli,
			path.join(packageAssetRoot, "scripts", "plan-canvas.cjs"),
			{ copyOnly: true },
		);
		if (await pathExists(planCanvasLib)) {
			await linkOrCopy(
				planCanvasLib,
				path.join(packageAssetRoot, "scripts", "lib", "plan-canvas"),
				{ copyOnly: true },
			);
		}
		if (await pathExists(loopbackGuard)) {
			await ensureDir(path.join(packageAssetRoot, "scripts", "lib"));
			await linkOrCopy(
				loopbackGuard,
				path.join(packageAssetRoot, "scripts", "lib", "loopback-guard.cjs"),
				{ copyOnly: true },
			);
		}
	}

	// Install/update packages listed in ~/.pi/agent/settings.json
	const piUpdateOk = await updatePiExtensions();
	if (!piUpdateOk) failed.push("pi update --extensions");

	// After packages are installed: write managed configuration overlays.
	const piLspConfigOk = await installPiLspConfig();
	if (!piLspConfigOk) failed.push("pi-lsp config");

	// Ensure extension config dir exists and write the managed overlay
	// (first install often has no config yet).
	const permissionConfigOk = await installPermissionSystemConfig();
	if (!permissionConfigOk) failed.push("pi-permission-system config");

	// Install package-managed global Hookify guards while preserving the
	// operator-owned enabled flag and every unrelated global rule.
	const hookifyRulesOk = await installHookifyRules();
	if (!hookifyRulesOk) failed.push("managed Hookify rules");

	// XDG seed for rpiv-advisor (guidance/effort only; never clobber modelKey).
	const advisorConfigOk = await installRpivAdvisorConfig();
	if (!advisorConfigOk) failed.push("rpiv-advisor config");

	// Seed pi-tool-display config (extension settings UI rewrites it at runtime).
	const toolDisplayConfigOk = await installPiToolDisplayConfig();
	if (!toolDisplayConfigOk) failed.push("pi-tool-display config");

	// Seed pi-unipi-notify config (its settings overlay rewrites it at runtime).
	const unipiNotifyConfigOk = await installPiUnipiNotifyConfig();
	if (!unipiNotifyConfigOk) failed.push("pi-unipi-notify config");

	// Seed pi-goal config (the /goal settings UI rewrites it at runtime).
	const piGoalConfigOk = await installPiGoalConfig();
	if (!piGoalConfigOk) failed.push("pi-goal config");

	// Authoritative managed overlay for @cortexkit/pi-magic-context.
	// Magic Context owns compaction; pi native compaction is disabled in
	// configs/agent-settings.json. Copy on every install (backup first).
	const magicContextConfigOk = await installMagicContextConfig();
	if (!magicContextConfigOk) failed.push("magic-context config");

	// Seed Plan-mode policy keys (the /plan settings UI rewrites the file at
	// runtime; an extension that re-registers built-in tool names otherwise
	// empties the automatic allowlist).
	const planModeConfigOk = await installPlanModeConfig();
	if (!planModeConfigOk) failed.push("pi-plan-mode config");

	if (failed.length > 0) {
		console.error(
			`\nInstall completed with ${failed.length} non-fatal issue(s): ${failed.join(", ")}`,
		);
		console.error(
			"Review the warnings above. Surfaces that did succeed are usable, but do not trust the install as clean.",
		);
		process.exitCode = 1;
	} else {
		console.log("Global installation to ~/.pi/agent completed successfully!");
	}
	console.log("Agents: ~/.pi/agent/agents/hkx/*.md  (runtime: hkx.<name>)");
	console.log(
		"Settings: configs/agent-settings.json → merge ~/.pi/agent/settings.json",
	);
	console.log(
		"Keybindings: configs/keybindings.json → merge ~/.pi/agent/keybindings.json",
	);
	console.log("Packages: pi update --extensions (from settings packages)");
	console.log("pi-lsp: configs/pi-lsp/pi-lsp.json → ~/.pi/agent/pi-lsp.json");
	console.log(
		"Hookify: configs/hkx-hookify/hookify.*.md → ~/.pi/agent/hookify/ (managed content; preserve enabled)",
	);
	console.log(
		"rpiv-advisor: configs/rpiv-advisor/advisor.json → seed ~/.config/rpiv-advisor/advisor.json (if missing)",
	);
	console.log(
		"pi-tool-display: configs/pi-tool-display/config.json → seed ~/.pi/agent/extensions/pi-tool-display/config.json (if missing)",
	);
	console.log(
		"pi-unipi-notify: configs/pi-unipi-notify/config.json → seed ~/.unipi/config/notify/config.json (if missing; 0600)",
	);
	console.log(
		"pi-goal: configs/pi-goal/pi-goal.json → seed ~/.pi/agent/pi-goal.json (if missing)",
	);
	console.log(
		"magic-context: configs/magic-context/magic-context.jsonc → ${XDG_CONFIG_HOME}/cortexkit/magic-context.jsonc (authoritative; backup previous)",
	);
	console.log(
		"pi-plan-mode: configs/pi-plan-mode/config.json → seed ~/.pi/agent/pi-plan-mode.json (missing managed keys only)",
	);
}

// Export the managed-overlay installer so the versioned smoke suite can
// exercise the real implementation against a temporary HOME/XDG_CONFIG_HOME
// instead of a duplicated mirror. main() only runs when this file is the
// entry point (node scripts/install.mjs), not when imported by a test.
const isMain =
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
	main().catch((err) => {
		console.error(err);
		process.exit(1);
	});
}

export {
	installHookifyRules,
	installMagicContextConfig,
	installPiGoalConfig,
	installPiUnipiNotifyConfig,
	installPlanModeConfig,
	// Exported for the retirement regression suite; main() uses it inline for
	// rules, commands/prompts, skills, and agents.
	pruneDanglingLinks,
};
