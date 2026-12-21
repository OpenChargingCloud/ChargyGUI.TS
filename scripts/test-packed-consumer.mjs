import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { rolldown } from "rolldown";
import { testPackedRuntime } from "./test-packed-runtime.mjs";

/**
 * Packs the real npm tarball, extracts it into an isolated consumer directory
 * under `artifacts/packed-consumer-*`, compiles a strict NodeNext TypeScript
 * consumer (`skipLibCheck: false`) exercising every declared package export
 * (`.`, `./wwcp-poi`, `./i18n.json`, `./validationRules.json`,
 * `./core/package.json`), and executes the compiled ESM output under Node.
 */

const root = fileURLToPath(new URL("../", import.meta.url));
const browserTest = process.argv.includes("--browser");
// The vector runner changes cwd to the extracted package.
const [vectors, fixtures] = process.argv.slice(2).filter(arg => arg !== "--browser").map(arg => path.resolve(arg));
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

    writeFileSync(path.join(consumer, "contracts.mts"), readFileSync(path.join(root, "scripts", "consumer-contracts.mts")));
    writeFileSync(path.join(consumer, "consumer.mts"), [
        'import {',
        '    escapeHTML,',
        '    EVSessionPanel,',
        '    VerificationReview, renderVerificationReview, supportsVerificationEvidence,',
        '    supportsLongTermReview, supportsCheckpointHistory, supportsArchiveCoverage,',
        '    pollTargetProblem,',
        '    reconcileDualCTRs,',
        '    renderDCCVerificationView,',
        '    renderReportDCCVerification,',
        '    renderUnverifiedDCCNotice,',
        '    declaredDCCs,',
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
        'expect(supportsLongTermReview() && supportsCheckpointHistory() && supportsArchiveCoverage(), "Long-term API missing");',
        '',
        'function expect(cond: boolean, message: string): void {',
        '    if (!cond) throw new Error(message);',
        '}',
        '',
        'expect(escapeHTML("<script>&") === "&lt;script&gt;&amp;", "escapeHTML failed");',
        'expect(typeof renderMeasurementDetails === "function", "renderMeasurementDetails missing");',
        'expect(typeof EVSessionPanel === "function", "EVSessionPanel missing");',
        'expect(typeof VerificationReview.openPackage === "function" && typeof renderVerificationReview === "function" && supportsVerificationEvidence(), "Review API missing");',
        'expect(typeof renderDualCTRMergeView === "function", "renderDualCTRMergeView missing");',
        'expect(typeof renderDCCVerificationView === "function" && typeof renderReportDCCVerification === "function", "DCC views missing");',
        'expect(typeof renderUnverifiedDCCNotice === "function" && declaredDCCs({ status: "valid", clockComparisonResults: [], evMeasurementResults: [], findings: [] }).length === 0, "Declared DCC notice missing");',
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
            exactOptionalPropertyTypes: true,
            noUncheckedIndexedAccess: true,
            skipLibCheck:      false,
            resolveJsonModule: true
        },
        files: ["consumer.mts", "contracts.mts"]
    }, null, 2) + "\n", "utf8");

    // Keep the emitted declarations usable by TypeScript 6 consumers.
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve("typescript/bin/tsc"), "--noEmit"], {
        cwd: consumer, stdio: "inherit"
    });
    execFileSync(process.execPath, [path.join(root, "scripts/tsc.mjs")], {
        cwd: consumer, stdio: "inherit"
    });
    execFileSync(process.execPath, ["consumer.mjs"], {
        cwd: consumer, stdio: "inherit"
    });

    const entry = path.join(consumer, "browser.mjs");
    writeFileSync(entry, [
        'export { POITrustService, checkLivePOISession, VerificationReview, renderVerificationReview } from "@open-charging-cloud/chargy-gui";',
        'export { TrustAnchor } from "@open-charging-cloud/chargy-gui/wwcp-poi";',
        'export { createVerificationReport, createWWCPPOIEvidenceVerifier } from "@open-charging-cloud/chargy-gui";'
    ].join("\n"));
    const bundle = await rolldown({ input: entry, platform: 'browser', cwd: consumer });
    try {
        const { output } = await bundle.generate({ format: 'esm' });
        const modules = new Set(output.flatMap(chunk => chunk.type === 'chunk' ? Object.keys(chunk.modules) : []));
        const count = [...modules].filter(id => id.replaceAll('\\', '/').endsWith('/wwcp-poi/dist/index.js')).length;
        if (count !== 1) throw new Error('Expected one WWCP/POI browser module, found ' + count);
        console.log('Packed browser bundle verified');
    } finally { await bundle.close(); }
    await testPackedRuntime(consumer, vectors, browserTest, fixtures);
    if (vectors) {
        writeFileSync(path.join(consumer, 'vectors.mjs'), readFileSync(path.join(root, 'scripts', 'test-poi-vectors.mjs')));
        execFileSync(process.execPath, ['vectors.mjs', vectors, ...(fixtures ? [fixtures] : [])], { cwd: consumer, stdio: 'inherit' });
    }
} finally {
    rmSync(consumer, { recursive: true, force: true });
}
