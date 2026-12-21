// Run after verify:reproducible. Exercise npm's real production dependency resolution outside the checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { compareDependencies } from './consumer-dependencies.mjs';

const root = realpathSync(resolve(import.meta.dirname, '..'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(root, 'artifacts/build-manifest.json'), 'utf8'));
assert.equal(manifest.package, pkg.name);
assert.equal(manifest.version, pkg.version);
assert.equal(manifest.reproducible, true);
const filename = pkg.name.slice(1).replace('/', '-') + '-' + pkg.version + '.tgz';
assert.equal(manifest.tarball.filename, filename);
const tarball = join(root, 'artifacts', filename);
const digest = createHash('sha512').update(readFileSync(tarball)).digest('hex');
assert.equal(digest, manifest.tarball.tgz.sha512);

const temp = realpathSync(tmpdir());
const cwd = mkdtempSync(join(temp, 'chargy-installed-'));
const env = { ...process.env };
delete env.NODE_PATH;
const run = (...args) => execFileSync(process.execPath, args, { cwd, env, stdio: 'inherit' });
try {
    const path = relative(root, cwd);
    assert.ok(path.startsWith('..' + sep) || resolve(path) === path, 'Use a temporary folder outside the repository');
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'chargy-consumer', private: true, type: 'module' }));
    copyFileSync(join(root, 'scripts/consumer-contracts.mts'), join(cwd, 'consumer-contracts.mts'));
    assert.ok(env.npm_execpath, 'Use npm run test:installed');
    run(env.npm_execpath, 'install', tarball, '--package-lock', '--ignore-scripts', '--omit=dev', '--strict-peer-deps', '--no-audit', '--no-fund');
    // Generate the reference afresh. Never compare to a stale artifact from a different build.
    const baseline = join(cwd, 'locked');
    const output = join(root, 'artifacts', 'consumer');
    run(join(root, 'scripts/generate-sbom.mjs'), '--out-dir', baseline);
    run(join(root, 'scripts/generate-sbom.mjs'), '--consumer-dir', cwd);
    run(join(root, 'scripts/validate-sboms.mjs'), '--consumer');
    run(join(root, 'scripts/verify-installed-tree.mjs'), '--consumer-dir', cwd);
    const readBom = dir => JSON.parse(readFileSync(join(dir, 'sbom.cdx.json'), 'utf8'));
    const diff = compareDependencies(readBom(baseline), readBom(output));
    const report = {
        schemaVersion: 1, tarballSha512: digest,
        releaseLockSha256: createHash('sha256').update(readFileSync(join(root, 'package-lock.json'))).digest('hex'),
        platform: process.platform, arch: process.arch, node: process.version, ...diff
    };
    writeFileSync(join(output, 'dependency-diff.json'), JSON.stringify(report, null, 2) + '\n');
    console.log('Consumer vs. release lockfile:', JSON.stringify(diff, null, 2));
    run('--input-type=module', '-e', `
        import assert from 'node:assert/strict';
        import { createRequire } from 'node:module';
        import { realpathSync } from 'node:fs';
        import { sep } from 'node:path';
        import * as gui from '@open-charging-cloud/chargy-gui';
        import { TrustAnchor } from '@open-charging-cloud/chargy-gui/wwcp-poi';
        import metadata from '@open-charging-cloud/chargy-gui/package.json' with { type: 'json' };
        import rules from '@open-charging-cloud/chargy-gui/validationRules.json' with { type: 'json' };
        assert.equal(metadata.version, process.argv[1]);
        assert.ok(rules && TrustAnchor.parse && gui.supportsVerificationEvidence() && gui.supportsLongTermReview()
            && gui.supportsCheckpointHistory() && gui.supportsArchiveCoverage());
        const entry = import.meta.resolve(metadata.name);
        const resolveGUI = createRequire(entry).resolve;
        const core = resolveGUI('@open-charging-cloud/chargy-core');
        const poi = resolveGUI('@open-charging-cloud/wwcp-poi');
        assert.equal(createRequire(core).resolve('@open-charging-cloud/wwcp-poi'), poi);
        for (const file of [new URL(entry), core, poi])
            assert.ok(realpathSync(file).startsWith(realpathSync('node_modules') + sep));
    `, pkg.version);
    for (const compiler of ['node_modules/typescript/bin/tsc', 'scripts/tsc.mjs']) {
        run(join(root, compiler), '--noEmit', '--module', 'NodeNext', '--target', 'ES2022', '--strict',
            '--skipLibCheck', 'false', '--exactOptionalPropertyTypes', '--noUncheckedIndexedAccess', 'consumer-contracts.mts');
    }
    console.log('Isolated production install, ESM exports and TypeScript 6/7 contracts passed.');
} finally {
    assert.equal(dirname(realpathSync(cwd)), temp);
    assert.match(basename(cwd), /^chargy-installed-[a-zA-Z0-9]{6}$/u);
    rmSync(cwd, { recursive: true, force: true });
}
