import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { compareDependencies } from './consumer-dependencies.mjs';

const root = 'pkg:npm/gui@1.0.0';
const component = (name, version, scope = 'required') => ({ name, version, scope, purl: 'pkg:npm/' + name + '@' + version });
const graph = (components, dependencies) => ({
    metadata: { component: { purl: root } }, components,
    dependencies: Object.entries(dependencies).map(([ref, dependsOn]) => ({ ref, dependsOn }))
});

test('distinguishes parallel versions, replaced packages and absent optional dependencies', () => {
    const a = component('a', '1'), b = component('a', '2');
    const old = component('old', '1'), optional = component('platform', '1', 'optional');
    const diff = compareDependencies(graph([a, old, optional], { [root]: [old.purl, a.purl] }),
        graph([b, a], { [root]: [b.purl], [b.purl]: [a.purl] }));
    assert.deepEqual(diff.multipleVersions, [{ name: 'a', versions: ['1', '2'] }]);
    assert.deepEqual(diff.added, [b.purl]);
    assert.deepEqual(diff.removed, [old.purl]);
    assert.deepEqual(diff.absentOptional, [optional.purl]);
    assert.equal(diff.addedEdges.length, 2);
    assert.equal(diff.removedEdges.length, 2);
});

test('detects changed parentage with identical component sets, ignoring ordering', () => {
    const a = component('a', '1'), b = component('b', '1');
    const locked = graph([a, b], { [root]: [a.purl, b.purl] });
    const moved = graph([b, a], { [root]: [a.purl], [a.purl]: [b.purl] });
    const diff = compareDependencies(locked, moved);
    assert.deepEqual(diff.added, []);
    assert.deepEqual(diff.removed, []);
    assert.deepEqual(diff.addedEdges, [a.purl + ' -> ' + b.purl]);
    assert.deepEqual(diff.removedEdges, [root + ' -> ' + b.purl]);
    assert.deepEqual(compareDependencies(locked, graph([b, a], { [root]: [b.purl, a.purl] })),
        compareDependencies(locked, locked));
});

test('rejects identity and integrity mismatches', () => {
    const locked = graph([{ ...component('a', '1'), hashes: [{ alg: 'SHA-512', content: 'abc' }] }], {});
    const changed = structuredClone(locked);
    changed.components[0].hashes[0].content = 'def';
    assert.throws(() => compareDependencies(locked, changed), /Integrity mismatch/);
    changed.metadata.component.purl += '-other';
    assert.throws(() => compareDependencies(locked, changed), /different GUI releases/);
});

test('walks actual nested and hoisted consumer packages and excludes uninstalled optional binaries', t => {
    const cwd = mkdtempSync(join(tmpdir(), 'chargy-sbom-'));
    t.after(() => rmSync(cwd, { force: true, recursive: true }));
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const install = (location, meta) => {
        mkdirSync(join(cwd, location), { recursive: true });
        writeFileSync(join(cwd, location, 'package.json'), JSON.stringify(meta));
        return meta;
    };
    const gui = 'node_modules/' + pkg.name;
    const hoisted = 'node_modules/helper', nested = gui + '/node_modules/helper';
    const packages = {
        [gui]: install(gui, { ...pkg, dependencies: { helper: '1', parent: '1' } }),
        [nested]: install(nested, { name: 'helper', version: '1.0.0' }),
        [hoisted]: install(hoisted, { name: 'helper', version: '2.0.0' }),
        'node_modules/parent': install('node_modules/parent', {
            name: 'parent', version: '1.0.0', dependencies: { helper: '2' }, optionalDependencies: { platform: '1' }
        }),
        'node_modules/platform': { version: '1.0.0' }
    };
    writeFileSync(join(cwd, 'package-lock.json'), JSON.stringify({ packages }));
    const generate = () => execFileSync(process.execPath, [join(import.meta.dirname, 'generate-sbom.mjs'),
        '--consumer-dir', cwd, '--out-dir', cwd], { stdio: 'pipe' });
    generate();
    const bom = JSON.parse(readFileSync(join(cwd, 'sbom.cdx.json'), 'utf8'));
    assert.equal(bom.components.length, 3);
    const edges = new Map(bom.dependencies.map(d => [d.ref, d.dependsOn]));
    assert.deepEqual(edges.get(bom.metadata.component.purl), ['pkg:npm/helper@1.0.0', 'pkg:npm/parent@1.0.0']);
    assert.deepEqual(edges.get('pkg:npm/parent@1.0.0'), ['pkg:npm/helper@2.0.0']);
    install(nested, { name: 'helper', version: '9.0.0' });
    assert.throws(generate, /lockfile differs from installation/);
    // Hoisting can produce two copies of one identity. Check integrity before merging them.
    packages[nested] = install(nested, { name: 'helper', version: '2.0.0' });
    packages[gui].dependencies.helper = '2';
    packages[nested].integrity = 'sha512-' + Buffer.alloc(64, 1).toString('base64');
    packages[hoisted].integrity = 'sha512-' + Buffer.alloc(64, 2).toString('base64');
    writeFileSync(join(cwd, 'package-lock.json'), JSON.stringify({ packages }));
    assert.throws(generate, /Integrity mismatch for duplicate helper@2.0.0/);
});
