import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

let outDirArg = null;
let consumerDir = null;
for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === "--out-dir" && process.argv[i + 1]) {
        outDirArg = path.resolve(process.argv[i + 1]);
        i++;
    } else if (process.argv[i] === "--consumer-dir" && process.argv[i + 1]) {
        consumerDir = path.resolve(process.argv[++i]);
    } else {
        throw new Error("Expected --out-dir or --consumer-dir followed by a directory");
    }
}
const artifactsDir = outDirArg ?? path.join(rootDir, "artifacts", consumerDir ? "consumer" : "");

const release = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8"));
const packagePath = consumerDir ? "node_modules/" + release.name : "";
const pkg = consumerDir
    ? JSON.parse(readFileSync(path.join(consumerDir, packagePath, "package.json"), "utf8"))
    : release;
if (pkg.name !== release.name || pkg.version !== release.version) throw new Error("Consumer package identity mismatch");
const lock = JSON.parse(readFileSync(path.join(consumerDir ?? rootDir, "package-lock.json"), "utf8"));

function encodePurlName(name) {
    if (name.startsWith("@")) {
        const [scope, pkgName] = name.split("/");
        return `%40${scope.slice(1)}/${pkgName}`;
    }
    return name;
}

function toPurl(name, version) {
    return `pkg:npm/${encodePurlName(name)}@${version}`;
}

function parseIntegrity(integrity) {
    if (typeof integrity !== "string") return [];
    const match = /^(sha512|sha384|sha256)-([A-Za-z0-9+/=]+)$/.exec(integrity.trim());
    if (!match) return [];
    const spdxAlg = match[1].toUpperCase();
    const cdxAlg  = spdxAlg.replace("SHA", "SHA-");
    const hex     = Buffer.from(match[2], "base64").toString("hex");
    return [{ alg: cdxAlg, spdxAlg, content: hex }];
}

function deterministicUuid(seed) {
    const bytes = createHash("sha256").update(seed).digest().subarray(0, 16);
    bytes[6] = (bytes[6] & 0x0f) | 0x50;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.toString("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function spdxId(name, version) {
    const clean = `${name}-${version}`.replace(/[^A-Za-z0-9.-]/g, "-");
    return `SPDXRef-Package-${clean}`;
}

const packagesMap = lock.packages ?? {};
if (consumerDir) {
    // npm records optional packages for other platforms too. Report only physical installs.
    // Keep the original paths so nested versions and hoisted peers still resolve correctly.
    for (const [location, meta] of Object.entries(packagesMap)) {
        if (!location) continue;
        if (!location.startsWith("node_modules/") || location.includes("..") || meta.link)
            throw new Error("Unexpected consumer install path " + location);
        const file = path.join(consumerDir, location, "package.json");
        if (!existsSync(file)) {
            delete packagesMap[location];
            continue;
        }
        const installed = JSON.parse(readFileSync(file, "utf8"));
        if (installed.version !== meta.version || installed.name !== (meta.name ?? location.replace(/^.*node_modules\//, "")))
            throw new Error("Consumer lockfile differs from installation at " + location);
    }
}

/**
 * Resolves a lockfile entry, dereferencing local workspace/file links when present.
 */
function dereferenceLockMeta(pkgPath) {
    const rawMeta = packagesMap[pkgPath];
    if (!rawMeta || typeof rawMeta !== "object") return null;
    if (rawMeta.link === true && typeof rawMeta.resolved === "string") {
        const target = packagesMap[rawMeta.resolved];
        if (target && typeof target === "object") {
            return { meta: target, resolved: `file:${rawMeta.resolved}` };
        }
    }
    return {
        meta:     rawMeta,
        resolved: typeof rawMeta.resolved === "string" ? rawMeta.resolved : "NOASSERTION"
    };
}

/**
 * Resolves `depName` from `parentPath` using Node's `node_modules` directory
 * lookup rules against `package-lock.json`'s `packages` map.
 */
function resolveLockPackagePath(parentPath, depName) {
    let cursor = parentPath;
    while (true) {
        const candidate = cursor === ""
            ? `node_modules/${depName}`
            : `${cursor}/node_modules/${depName}`;
        if (Object.prototype.hasOwnProperty.call(packagesMap, candidate)) {
            return candidate;
        }
        if (cursor === "") {
            return null;
        }
        const idx = cursor.lastIndexOf("/node_modules/");
        cursor = idx === -1 ? "" : cursor.slice(0, idx);
    }
}

// Include peers present in the lockfile. Peers resolve next to the consumer, not inside it.
function dependenciesOf(pkgPath, meta) {
    const edges = [];
    const peers = meta.peerDependencies ?? {};
    const direct = meta.dependencies ?? {};
    const optional = meta.optionalDependencies ?? {};
    for (const name of [...new Set([...Object.keys(direct), ...Object.keys(optional), ...Object.keys(peers)])].sort()) {
        const peer = !Object.hasOwn(direct, name) && !Object.hasOwn(optional, name);
        const isOptional = Object.hasOwn(optional, name) || (peer && meta.peerDependenciesMeta?.[name]?.optional === true);
        const parent = peer ? pkgPath.replace(/(?:^|\/)node_modules\/(?:@[^/]+\/)?[^/]+$/, '') : pkgPath;
        const target = resolveLockPackagePath(parent, name);
        if (target) edges.push({ target, isOptional });
        else if (!isOptional) throw new Error(`Missing required dependency ${name} of ${pkgPath}`);
    }
    return edges;
}

// Walk the runtime + optional dependency graph starting from the root package.json.
// This ensures optional runtime dependencies (e.g. `pngjs`) are never dropped even
// when npm marks them `devOptional: true` because a devDependency also references them.
const reachable = new Map(); // pkgPath -> { optional: boolean }
const queue = [];

function enqueue(pkgPath, optional) {
    if (!pkgPath) return;
    const entry = dereferenceLockMeta(pkgPath);
    if (!entry || typeof entry.meta.version !== "string") return;

    const existing = reachable.get(pkgPath);
    if (existing) {
        // Upgrade optional -> required if a required path reaches this package.
        if (existing.optional && !optional) {
            existing.optional = false;
            queue.push({ pkgPath, optional: false });
        }
        return;
    }

    reachable.set(pkgPath, { optional });
    queue.push({ pkgPath, optional });
}

for (const dep of Object.keys(pkg.dependencies ?? {}).sort()) {
    const target = resolveLockPackagePath(packagePath, dep);
    if (!target) throw new Error("Missing required root dependency " + dep);
    enqueue(target, false);
}
for (const dep of Object.keys(pkg.optionalDependencies ?? {}).sort()) {
    enqueue(resolveLockPackagePath(packagePath, dep), true);
}

while (queue.length > 0) {
    const { pkgPath, optional } = queue.shift();
    const { meta } = dereferenceLockMeta(pkgPath);
    for (const { target, isOptional } of dependenciesOf(pkgPath, meta))
        enqueue(target, optional || isOptional);
}

const runtimeEntries = [];
for (const [pkgPath, state] of reachable.entries()) {
    const { meta, resolved } = dereferenceLockMeta(pkgPath);
    const name = meta.name ?? pkgPath.replace(/^.*node_modules\//, "");

    const resolvedDeps = [];
    const resolvedOptDeps = [];
    for (const { target, isOptional } of dependenciesOf(pkgPath, meta)) {
        const { meta: depMeta } = dereferenceLockMeta(target);
        const depName = depMeta.name ?? target.replace(/^.*node_modules\//, "");
        (isOptional ? resolvedOptDeps : resolvedDeps).push({ name: depName, version: depMeta.version, optional: isOptional });
    }

    runtimeEntries.push({
        pkgPath,
        name,
        version:         meta.version,
        license:         typeof meta.license === "string" ? meta.license : "NOASSERTION",
        optional:        state.optional,
        resolved,
        hashes:          parseIntegrity(meta.integrity),
        resolvedDeps,
        resolvedOptDeps
    });
}

// Deduplicate by name@version, preferring non-optional and shortest path
const deduped = new Map();
for (const entry of runtimeEntries.sort((a, b) => a.pkgPath.localeCompare(b.pkgPath))) {
    const key = `${entry.name}@${entry.version}`;
    const existing = deduped.get(key);
    if (!existing) {
        deduped.set(key, entry);
    } else {
        assert.deepEqual(existing.hashes, entry.hashes, "Integrity mismatch for duplicate " + key);
        if (existing.optional && !entry.optional) {
            existing.optional = false;
        }
        const depKeys = new Set(existing.resolvedDeps.map(d => `${d.name}@${d.version}`));
        for (const d of entry.resolvedDeps) {
            const dk = `${d.name}@${d.version}`;
            if (!depKeys.has(dk)) {
                existing.resolvedDeps.push(d);
                depKeys.add(dk);
            }
        }
        const optKeys = new Set(existing.resolvedOptDeps.map(d => `${d.name}@${d.version}`));
        for (const d of entry.resolvedOptDeps) {
            const dk = `${d.name}@${d.version}`;
            if (!optKeys.has(dk)) {
                existing.resolvedOptDeps.push(d);
                optKeys.add(dk);
            }
        }
    }
}

const components = [...deduped.values()].sort((a, b) =>
    a.name.localeCompare(b.name) || a.version.localeCompare(b.version)
);

const rootPurl = toPurl(pkg.name, pkg.version);
const rootBomRef = rootPurl;

const epochSeconds = process.env.SOURCE_DATE_EPOCH !== undefined && /^\d+$/.test(process.env.SOURCE_DATE_EPOCH)
    ? Number(process.env.SOURCE_DATE_EPOCH)
    : null;
const timestamp = epochSeconds !== null
    ? new Date(epochSeconds * 1000).toISOString()
    : "1970-01-01T00:00:00.000Z";

function resolveRootRef(depName) {
    const depPath = resolveLockPackagePath(packagePath, depName);
    if (!depPath || !reachable.has(depPath)) return null;
    const { meta: depMeta } = dereferenceLockMeta(depPath);
    const resolvedName = depMeta.name ?? depPath.replace(/^.*node_modules\//, "");
    return { name: resolvedName, version: depMeta.version };
}

const cdxComponents = components.map(comp => {
    const bomRef = toPurl(comp.name, comp.version);
    const out = {
        type:      "library",
        "bom-ref": bomRef,
        name:      comp.name,
        version:   comp.version,
        scope:     comp.optional ? "optional" : "required",
        purl:      bomRef
    };
    if (comp.license !== "NOASSERTION") {
        out.licenses = [{ license: { id: comp.license } }];
    }
    if (comp.hashes.length > 0) {
        out.hashes = comp.hashes.map(h => ({ alg: h.alg, content: h.content }));
    }
    if (comp.resolved.startsWith("https://") || comp.resolved.startsWith("http://")) {
        out.externalReferences = [{ type: "distribution", url: comp.resolved }];
    }
    return out;
});

const rootDirectRefs = [
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.optionalDependencies ?? {})
]
    .sort()
    .map(name => resolveRootRef(name))
    .filter(Boolean)
    .map(ref => toPurl(ref.name, ref.version));

const cdxDependencies = [
    { ref: rootBomRef, dependsOn: [...new Set(rootDirectRefs)].sort() },
    ...components.map(comp => ({
        ref:       toPurl(comp.name, comp.version),
        dependsOn: [...new Set([
            ...comp.resolvedDeps.map(d => toPurl(d.name, d.version)),
            ...comp.resolvedOptDeps.map(d => toPurl(d.name, d.version))
        ])].sort()
    }))
];

const contentSeed = JSON.stringify({ rootPurl, components: cdxComponents.map(c => c["bom-ref"]),
    ...(consumerDir ? { scope: "installed-consumer", dependencies: cdxDependencies } : {}) });

const cyclonedx = {
    $schema:      "http://cyclonedx.org/schema/bom-1.6.schema.json",
    bomFormat:    "CycloneDX",
    specVersion:  "1.6",
    serialNumber: `urn:uuid:${deterministicUuid(`cdx:${contentSeed}`)}`,
    version:      1,
    metadata: {
        timestamp,
        tools: {
            components: [{
                type:    "application",
                name:    "chargy-gui-sbom-generator",
                version: pkg.version
            }]
        },
        component: {
            type:        "library",
            "bom-ref":   rootBomRef,
            name:        pkg.name,
            version:     pkg.version,
            description: pkg.description,
            purl:        rootPurl,
            licenses:    [{ license: { id: pkg.license } }],
            supplier:    { name: typeof pkg.author === "string" ? pkg.author : "GraphDefined GmbH" }
        }
    },
    components:   cdxComponents,
    dependencies: cdxDependencies
};

const rootSpdxId = spdxId(pkg.name, pkg.version);
const spdxPackages = [
    {
        SPDXID:           rootSpdxId,
        name:             pkg.name,
        versionInfo:      pkg.version,
        downloadLocation: pkg.repository?.url ?? "NOASSERTION",
        filesAnalyzed:    false,
        supplier:         `Organization: ${typeof pkg.author === "string" ? pkg.author : "GraphDefined GmbH"}`,
        licenseConcluded: pkg.license ?? "NOASSERTION",
        licenseDeclared:  pkg.license ?? "NOASSERTION",
        copyrightText:    "Copyright (c) 2018-2026 GraphDefined GmbH",
        externalRefs: [{
            referenceCategory: "PACKAGE-MANAGER",
            referenceType:     "purl",
            referenceLocator:  rootPurl
        }]
    },
    ...components.map(comp => {
        const entry = {
            SPDXID:           spdxId(comp.name, comp.version),
            name:             comp.name,
            versionInfo:      comp.version,
            downloadLocation: comp.resolved.startsWith("https://") || comp.resolved.startsWith("http://")
                ? comp.resolved
                : "NOASSERTION",
            filesAnalyzed:    false,
            licenseConcluded: comp.license,
            licenseDeclared:  comp.license,
            copyrightText:    "NOASSERTION",
            externalRefs: [{
                referenceCategory: "PACKAGE-MANAGER",
                referenceType:     "purl",
                referenceLocator:  toPurl(comp.name, comp.version)
            }]
        };
        if (comp.hashes.length > 0) {
            entry.checksums = comp.hashes.map(h => ({
                algorithm:     h.spdxAlg,
                checksumValue: h.content
            }));
        }
        return entry;
    })
];

const spdxRelationships = [
    {
        spdxElementId:      "SPDXRef-DOCUMENT",
        relationshipType:   "DESCRIBES",
        relatedSpdxElement: rootSpdxId
    }
];
const seenRelationships = new Set([`SPDXRef-DOCUMENT|DESCRIBES|${rootSpdxId}`]);
function addSpdxRelationship(spdxElementId, relationshipType, relatedSpdxElement) {
    const key = `${spdxElementId}|${relationshipType}|${relatedSpdxElement}`;
    if (seenRelationships.has(key)) return;
    seenRelationships.add(key);
    spdxRelationships.push({ spdxElementId, relationshipType, relatedSpdxElement });
}

for (const dep of Object.keys(pkg.dependencies ?? {}).sort()) {
    const ref = resolveRootRef(dep);
    if (ref) {
        addSpdxRelationship(rootSpdxId, "DEPENDS_ON", spdxId(ref.name, ref.version));
    }
}

for (const dep of Object.keys(pkg.optionalDependencies ?? {}).sort()) {
    const ref = resolveRootRef(dep);
    if (ref) {
        addSpdxRelationship(spdxId(ref.name, ref.version), "OPTIONAL_DEPENDENCY_OF", rootSpdxId);
    }
}

for (const comp of components) {
    const source = spdxId(comp.name, comp.version);
    for (const dep of [...comp.resolvedDeps].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))) {
        const target = spdxId(dep.name, dep.version);
        if (target !== source) {
            addSpdxRelationship(source, "DEPENDS_ON", target);
        }
    }
    for (const dep of [...comp.resolvedOptDeps].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))) {
        const target = spdxId(dep.name, dep.version);
        if (target !== source) {
            addSpdxRelationship(target, "OPTIONAL_DEPENDENCY_OF", source);
        }
    }
}

const spdx = {
    spdxVersion:       "SPDX-2.3",
    dataLicense:       "CC0-1.0",
    SPDXID:            "SPDXRef-DOCUMENT",
    name:              `${pkg.name}-${pkg.version}`,
    documentNamespace: `https://open.charging.cloud/spdx/${encodePurlName(pkg.name)}-${pkg.version}-${deterministicUuid(`spdx:${contentSeed}`)}`,
    creationInfo: {
        created:  timestamp,
        creators: [
            `Organization: ${typeof pkg.author === "string" ? pkg.author : "GraphDefined GmbH"}`,
            `Tool: chargy-gui-sbom-generator-${pkg.version}`
        ]
    },
    packages:      spdxPackages,
    relationships: spdxRelationships
};

mkdirSync(artifactsDir, { recursive: true });
const cdxPath  = path.join(artifactsDir, "sbom.cdx.json");
const spdxPath = path.join(artifactsDir, "sbom.spdx.json");

writeFileSync(cdxPath,  JSON.stringify(cyclonedx, null, 2) + "\n", "utf8");
writeFileSync(spdxPath, JSON.stringify(spdx,      null, 2) + "\n", "utf8");

console.log(`Generated deterministic SBOMs for ${pkg.name}@${pkg.version} (${components.length} runtime/optional components):`);
console.log(`  - ${path.relative(rootDir, cdxPath)}`);
console.log(`  - ${path.relative(rootDir, spdxPath)}`);
