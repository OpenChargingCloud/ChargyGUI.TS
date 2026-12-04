import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Packs the real npm tarball, extracts it into an isolated consumer directory
 * under `artifacts/packed-consumer-*`, compiles a strict NodeNext TypeScript
 * consumer (`skipLibCheck: false`) exercising every declared package export
 * (`.`, `./wwcp-poi`, `./i18n.json`, `./validationRules.json`,
 * `./core/package.json`), and executes the compiled ESM output under Node.
 */

const root = fileURLToPath(new URL("../", import.meta.url));
const artifacts = path.join(root, "artifacts");
mkdirSync(artifacts, { recursive: true });
const consumer = mkdtempSync(path.join(artifacts, "packed-consumer-"));

try {
    const { name, version } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    const packArgs = [
        "pack", "--ignore-scripts", "--silent",
        "--pack-destination", consumer,
        "--cache", path.join(consumer, ".npm-cache")
    ];
    if (process.env.npm_execpath) {
        execFileSync(process.execPath, [process.env.npm_execpath, ...packArgs], {
            cwd: root, stdio: ["ignore", "ignore", "inherit"]
        });
    } else if (process.platform === "win32") {
        execFileSync("cmd.exe", ["/d", "/c", "npm", ...packArgs], {
            cwd: root, stdio: ["ignore", "ignore", "inherit"]
        });
    } else {
        execFileSync("npm", packArgs, {
            cwd: root, stdio: ["ignore", "ignore", "inherit"]
        });
    }

    const archives = readdirSync(consumer).filter(file => file.endsWith(".tgz"));
    if (archives.length !== 1)
        throw new Error(`Expected exactly one packed archive in ${consumer}, found: ${archives.join(", ") || "none"}`);
    const filename = archives[0];

    const installed = path.join(consumer, "node_modules", name);
    mkdirSync(installed, { recursive: true });
    // Relative forward-slash paths avoid GNU tar on Windows misinterpreting drive letters as remote hosts.
    const relative = (to) => path.relative(consumer, to).split(path.sep).join("/");
    execFileSync("tar", [
        "-xf", relative(path.join(consumer, filename)),
        "--strip-components=1",
        "-C", relative(installed)
    ], { cwd: consumer });

    writeFileSync(path.join(consumer, "package.json"), JSON.stringify({ private: true, type: "module" }) + "\n", "utf8");

    // Verify source maps inside the packed tarball embed sourcesContent (inlineSources: true)
    const distDir = path.join(installed, "dist");
    const mapFiles = readdirSync(distDir).filter(f => f.endsWith(".js.map"));
    if (mapFiles.length === 0)
        throw new Error("Expected .js.map files in packed dist/");
    for (const mapFile of mapFiles) {
        const parsedMap = JSON.parse(readFileSync(path.join(distDir, mapFile), "utf8"));
        if (!Array.isArray(parsedMap.sourcesContent) || parsedMap.sourcesContent.length === 0)
            throw new Error(`Packed source map dist/${mapFile} is missing embedded sourcesContent`);
    }

    writeFileSync(path.join(consumer, "consumer.mts"), [
        'import {',
        '    escapeHTML,',
        '    EVSessionPanel,',
        '    pollTargetProblem,',
        '    reconcileDualCTRs,',
        '    renderDualCTRMergeView,',
        '    renderMeasurementDetails,',
        '    resolveI18NString,',
        '    SessionElementRegistry,',
        '    stationEVSEId,',
        '    drunkenBishop,',
        '    fingerprintBytes',
        '} from "@open-charging-cloud/chargy-gui";',
        'import { TrustAnchor, TRUST_ANCHOR_CONTEXT } from "@open-charging-cloud/chargy-gui/wwcp-poi";',
        'import i18n from "@open-charging-cloud/chargy-gui/i18n.json" with { type: "json" };',
        'import validationRules from "@open-charging-cloud/chargy-gui/validationRules.json" with { type: "json" };',
        'import corePkg from "@open-charging-cloud/chargy-gui/core/package.json" with { type: "json" };',
        'import guiPkg from "@open-charging-cloud/chargy-gui/package.json" with { type: "json" };',
        '',
        'function expect(cond: boolean, message: string): void {',
        '    if (!cond) throw new Error(message);',
        '}',
        '',
        'expect(escapeHTML("<script>&") === "&lt;script&gt;&amp;", "escapeHTML failed");',
        'expect(typeof renderMeasurementDetails === "function", "renderMeasurementDetails missing");',
        'expect(typeof EVSessionPanel === "function", "EVSessionPanel missing");',
        'expect(typeof renderDualCTRMergeView === "function", "renderDualCTRMergeView missing");',
        'expect(typeof reconcileDualCTRs === "function", "reconcileDualCTRs missing");',
        'expect(resolveI18NString({ en: "OK", de: "In Ordnung" }, "de-DE") === "In Ordnung", "resolveI18NString failed");',
        'expect(stationEVSEId("  DE*POI*E1*1 ") === "DE*POI*E1*1", "stationEVSEId failed");',
        'expect(pollTargetProblem(new URL("https://poi.example/proof"), false) === null, "https allowed");',
        'expect(pollTargetProblem(new URL("http://poi.example/proof"), false) !== null, "http rejected");',
        'expect(drunkenBishop(fingerprintBytes("0123456789abcdef")).length === 153, "drunkenBishop grid size");',
        'const registry = new SessionElementRegistry();',
        'expect(registry.get({ "@id": "session-1" }) === undefined, "registry initial get");',
        'expect(typeof TrustAnchor.parse === "function", "TrustAnchor.parse missing");',
        'expect(typeof TRUST_ANCHOR_CONTEXT === "string", "TRUST_ANCHOR_CONTEXT missing");',
        'expect(typeof i18n === "object", "i18n.json missing");',
        'expect(typeof validationRules === "object", "validationRules.json missing");',
        'expect(corePkg.name === "@open-charging-cloud/chargy-core", "core/package.json name mismatch");',
        `expect(guiPkg.version === ${JSON.stringify(version)}, "package.json version mismatch");`,
        'console.log(`Packed consumer verified: ${guiPkg.name}@${guiPkg.version} (core ${corePkg.version})`);'
    ].join("\n") + "\n", "utf8");

    writeFileSync(path.join(consumer, "tsconfig.json"), JSON.stringify({
        compilerOptions: {
            module:            "NodeNext",
            moduleResolution:  "NodeNext",
            target:            "ES2022",
            lib:               ["ES2022", "DOM", "DOM.Iterable"],
            strict:            true,
            skipLibCheck:      false,
            resolveJsonModule: true
        },
        files: ["consumer.mts"]
    }, null, 2) + "\n", "utf8");

    execFileSync(process.execPath, [path.join(root, "node_modules/typescript/bin/tsc")], {
        cwd: consumer, stdio: "inherit"
    });
    execFileSync(process.execPath, ["consumer.mjs"], {
        cwd: consumer, stdio: "inherit"
    });
} finally {
    rmSync(consumer, { recursive: true, force: true });
}
