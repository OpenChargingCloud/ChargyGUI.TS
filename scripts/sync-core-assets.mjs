import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir  = path.join(rootDir, "dist", "core");

fs.mkdirSync(outDir, { recursive: true });

for (const asset of ["i18n.json", "validationRules.json", "package.json"]) {
    const src = require.resolve(`@open-charging-cloud/chargy-core/${asset}`);
    fs.copyFileSync(src, path.join(outDir, asset));
}
