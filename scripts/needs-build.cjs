// Exit 1 when the production build is missing or older than the source, so run.cmd / run.sh
// know to rebuild after an update without rebuilding on every start.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const stamp = path.join(root, ".next", "BUILD_ID");
if (!fs.existsSync(stamp)) process.exit(1);
const built = fs.statSync(stamp).mtimeMs;

function newest(dir) {
  let t = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    t = Math.max(t, entry.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs);
  }
  return t;
}

const sources = ["app", "components", "lib", "public", "package.json", "next.config.ts", "tsconfig.json"]
  .map((s) => path.join(root, s))
  .filter(fs.existsSync);
const changed = Math.max(...sources.map((s) => (fs.statSync(s).isDirectory() ? newest(s) : fs.statSync(s).mtimeMs)));
process.exit(changed > built ? 1 : 0);
