#!/usr/bin/env node
/**
 * npm run mcp:install [-- --url http://localhost:3001]
 *
 * Adds the FM Deal Maker MCP server to Claude Desktop's config (backing the old file up first)
 * and prints the one-line command for Claude Code and the snippet for other MCP apps.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const server = path.join(path.dirname(fileURLToPath(import.meta.url)), "server.mjs");
const urlArg = process.argv.indexOf("--url");
const url = urlArg > -1 ? process.argv[urlArg + 1] : "";
// The full path to this Node, because GUI apps like Claude Desktop don't always get the shell's PATH.
const entry = { command: process.execPath, args: [server], ...(url ? { env: { FM_DEAL_URL: url } } : {}) };

function desktopConfigDirs() {
  const home = os.homedir();
  if (process.platform === "darwin") return [path.join(home, "Library", "Application Support", "Claude")];
  if (process.platform === "win32") {
    const dirs = [path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "Claude")];
    // The Microsoft Store build keeps its config inside its package folder.
    const pkgs = path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "Packages");
    try {
      for (const p of fs.readdirSync(pkgs).filter((n) => n.startsWith("Claude_")))
        dirs.push(path.join(pkgs, p, "LocalCache", "Roaming", "Claude"));
    } catch {}
    return dirs;
  }
  return [path.join(home, ".config", "Claude")];
}

let installed = 0;
for (const dir of desktopConfigDirs()) {
  if (!fs.existsSync(dir)) continue;
  const file = path.join(dir, "claude_desktop_config.json");
  let config = {};
  if (fs.existsSync(file)) {
    try {
      config = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      console.log(`! ${file} isn't valid JSON, so it was left alone. Add the snippet below by hand.`);
      continue;
    }
    fs.copyFileSync(file, file + ".bak");
  }
  config.mcpServers = { ...config.mcpServers, "fm-deal-maker": entry };
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
  console.log(`✓ Claude Desktop: added to ${file}`);
  installed++;
}
if (installed) console.log("  Quit Claude Desktop fully (system tray too) and reopen it to load the tools.\n");
else console.log("Claude Desktop isn't installed (no config folder found) – skipped.\n");

const envFlag = url ? ` -e FM_DEAL_URL=${url}` : "";
console.log("Claude Code – run once:");
console.log(`  claude mcp add --scope user fm-deal-maker${envFlag} -- "${process.execPath}" "${server}"\n`);
console.log("Other MCP apps (Cursor, LM Studio, ...) – add to their mcpServers config:");
console.log(JSON.stringify({ "fm-deal-maker": entry }, null, 2));
if (!url) console.log("\nThe tools expect the app on http://localhost:3000. If you run it on another port, re-run with: npm run mcp:install -- --url http://localhost:3001");
