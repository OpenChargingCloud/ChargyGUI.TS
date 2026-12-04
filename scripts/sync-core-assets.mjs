import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir  = path.join(rootDir, "dist", "core");

// dist/core/package.json is how the apps learn - and show their users - which
// chargy-core they run. It is copied from node_modules, so a checkout whose
// node_modules predate the last lockfile change (a pull without `npm ci`)
// would ship a stale version: chargy-gui 0.4.0 went to npm reporting
// chargy-core 0.20.0 while depending on 0.21.0. The installed core must be the
// one the lockfile names, or there is no build.
const installedCore = JSON.parse(fs.readFileSync(require.resolve("@open-charging-cloud/chargy-core/package.json"), "utf8"));
const lockfile      = JSON.parse(fs.readFileSync(path.join(rootDir, "package-lock.json"), "utf8"));
const lockedCore    = lockfile.packages?.["node_modules/@open-charging-cloud/chargy-core"]?.version;

if (installedCore.version !== lockedCore) {
    console.error(`chargy-core ${String(installedCore.version)} is installed, but package-lock.json names ${String(lockedCore)}. Run \`npm ci\` and build again.`);
    process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

for (const asset of ["i18n.json", "validationRules.json", "package.json"]) {
    const src = require.resolve(`@open-charging-cloud/chargy-core/${asset}`);
    fs.copyFileSync(src, path.join(outDir, asset));
}
