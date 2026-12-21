import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const consumer = process.argv[2] === '--consumer-dir' ? process.argv[3] : undefined;
const output = new URL(consumer ? 'artifacts/consumer/' : 'artifacts/', root);
const read = name => JSON.parse(readFileSync(new URL(name, output), 'utf8'));
const cdx = read('sbom.cdx.json');
const spdx = read('sbom.spdx.json');
assert.ok(process.env.npm_execpath, 'Run via npm run sbom:tree');
const installation = JSON.parse(execFileSync(process.execPath, [process.env.npm_execpath, 'ls', '--offline', '--omit=dev', '--all', '--json'],
    { cwd: consumer ?? fileURLToPath(root), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
const tree = consumer ? installation.dependencies[cdx.metadata.component.name] : installation;
const key = (name, version) => name + '@' + version;
const cdxNames = new Map([cdx.metadata.component, ...cdx.components].map(c => [c['bom-ref'], key(c.name, c.version)]));
const spdxNames = new Map(spdx.packages.map(c => [c.SPDXID, key(c.name, c.versionInfo)]));
assert.deepEqual(new Set(cdxNames.values()), new Set(spdxNames.values()), 'SBOM component sets differ');
const edge = (from, to) => from + ' -> ' + to;
const cdxEdges = new Set(cdx.dependencies.flatMap(dep => dep.dependsOn.map(id => edge(cdxNames.get(dep.ref), cdxNames.get(id)))));
const spdxEdges = new Set();
for (const rel of spdx.relationships) {
    const from = spdxNames.get(rel.spdxElementId), to = spdxNames.get(rel.relatedSpdxElement);
    if (rel.relationshipType === 'DEPENDS_ON') spdxEdges.add(edge(from, to));
    if (rel.relationshipType === 'OPTIONAL_DEPENDENCY_OF') spdxEdges.add(edge(to, from));
}
assert.deepEqual(cdxEdges, spdxEdges, 'SBOM dependency graphs differ');

const installed = new Set(), edges = new Set();
function visit(parent, node) {
    assert.ok(!node.problems?.length, JSON.stringify(node.problems));
    for (const [name, child] of Object.entries(node.dependencies ?? {})) {
        if (!child.version) continue; // npm includes empty objects for unavailable platform binaries.
        const id = key(name, child.version);
        installed.add(id);
        edges.add(edge(parent, id));
        visit(id, child);
    }
}
const rootId = key(consumer ? cdx.metadata.component.name : tree.name, tree.version);
assert.equal(cdxNames.get(cdx.metadata.component['bom-ref']), rootId);
visit(rootId, tree);
const missing = new Set(cdx.components.map(c => key(c.name, c.version)));
for (const id of installed) assert.ok(missing.delete(id), 'Installed package missing from SBOMs: ' + id);
for (const pair of edges) assert.ok(cdxEdges.has(pair), 'Installed dependency missing from SBOMs: ' + pair);
for (const c of cdx.components) {
    const id = key(c.name, c.version);
    if (missing.has(id)) assert.equal(c.scope, 'optional', 'Required package missing from installation: ' + id);
}
const report = { root: rootId, platform: process.platform, arch: process.arch, node: process.version,
    installed: [...installed].sort(), edges: [...edges].sort(), absentOptional: [...missing].sort() };
if (consumer) {
    assert.equal(missing.size, 0, 'Consumer inventories must contain installed components only');
    assert.deepEqual(edges, cdxEdges, 'Consumer inventory differs from npm ls');
}
writeFileSync(new URL('installed-tree.json', output), JSON.stringify(report, null, 2) + '\n');
console.log(`Matched ${installed.size} packages and ${edges.size} edges. ${missing.size} optional packages absent.`);
