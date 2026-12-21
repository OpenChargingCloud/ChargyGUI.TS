import assert from 'node:assert/strict';

// Compare package identities and directed edges, independently of npm's hoisting layout.
export function compareDependencies(locked, installed) {
    const root = locked.metadata.component.purl;
    assert.equal(installed.metadata.component.purl, root, 'Cannot compare different GUI releases');
    const index = bom => new Map(bom.components.map(c => [c.purl, c]));
    const before = index(locked), after = index(installed);
    const difference = (a, b) => [...a].filter(value => !b.has(value)).sort();
    const edges = bom => new Set(bom.dependencies.flatMap(({ ref, dependsOn }) =>
        dependsOn.map(target => ref + ' -> ' + target)));
    const from = edges(locked), to = edges(installed);
    const missing = difference(before.keys(), after);
    const versions = new Map();
    for (const [id, component] of after) {
        const previous = before.get(id);
        if (previous) assert.deepEqual(component.hashes, previous.hashes, 'Integrity mismatch for ' + id);
        const set = versions.get(component.name) ?? new Set();
        set.add(component.version);
        versions.set(component.name, set);
    }
    return {
        root,
        lockedComponents: before.size,
        installedComponents: after.size,
        added: difference(after.keys(), before),
        removed: missing.filter(id => before.get(id).scope !== 'optional'),
        absentOptional: missing.filter(id => before.get(id).scope === 'optional'),
        multipleVersions: [...versions.keys()].sort().filter(name => versions.get(name).size > 1)
            .map(name => ({ name, versions: [...versions.get(name)].sort() })),
        addedEdges: difference(to, from),
        removedEdges: difference(from, to)
    };
}
