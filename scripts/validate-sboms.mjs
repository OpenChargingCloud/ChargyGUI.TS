import Ajv from "ajv";
import addFormats from "ajv-formats-draft2019";
import { readFile } from "node:fs/promises";
import path from "node:path";

// The official CycloneDX 1.6 and SPDX 2.3 release commits.
const cdx = "https://raw.githubusercontent.com/CycloneDX/specification/55343ba19dee1785acf1ce9191540d5fd7b590db/schema/";
const spdx = "https://raw.githubusercontent.com/spdx/spdx-spec/aadf3b0b8dbbabdb4d880b0fc714255fea436ff7/schemas/";
const schemas = {
    "bom-1.6.schema.json": cdx + "bom-1.6.schema.json",
    "spdx.schema.json": cdx + "spdx.schema.json",
    "jsf-0.82.schema.json": cdx + "jsf-0.82.schema.json",
    "spdx-2.3.schema.json": spdx + "spdx-schema.json"
};
const ajv = new Ajv({ allErrors: true, format: "full" });
addFormats(ajv, { formats: ["iri-reference", "idn-email"] });
const localDir = process.argv[2];
for (const [filename, url] of Object.entries(schemas)) {
    let contents;
    if (localDir) {
        contents = await readFile(path.join(localDir, filename), "utf8");
    } else {
        const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
        if (!response.ok) throw new Error(`Cannot load ${url} (HTTP ${response.status})`);
        contents = await response.text();
    }
    ajv.addSchema(JSON.parse(contents), filename);
}

for (const [filename, schema] of [["sbom.cdx.json", "bom-1.6.schema.json"], ["sbom.spdx.json", "spdx-2.3.schema.json"]]) {
    const bom = JSON.parse(await readFile(new URL("../artifacts/" + filename, import.meta.url), "utf8"));
    if (!ajv.validate(schema, bom))
        throw new Error(filename + " — " + ajv.errorsText(ajv.errors, { separator: "\n" }));
    console.log(filename + " passed " + schema);
}
