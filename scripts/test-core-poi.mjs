// Test pinned trees without changing sibling checkouts or installing dependencies.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const parent = resolve(process.argv.slice(2).find(arg => arg !== '--browser') ?? join(root, '..'));
const pins = [
    ['WWCP_POI.TS', '20fdabe290f28de873733608017d7a7d95504f7c', ['index.js']],
    ['ChargyCore.TS', '898f2e547d2820efd0d8991fbaaa623f33284051', ['node/index.js', 'browser/index.js']]
];
const artifacts = join(root, 'artifacts');
mkdirSync(artifacts, { recursive: true });
const workspace = mkdtempSync(join(artifacts, 'integration-'));
const gui = join(workspace, 'gui');
const runIn = (cwd, script, ...args) => execFileSync(process.execPath, [resolve(root, script), ...args],
    { cwd, stdio: 'inherit', env: { ...process.env, DO_NOT_TRACK: '1', npm_config_update_notifier: 'false',
        npm_config_offline: 'true', npm_config_audit: 'false', npm_config_fund: 'false' } });
const run = (...args) => runIn(gui, ...args);

// Exercise the published file allowlists, including types and JSON, before building the GUI.
function unpackDependency(repo, source, dest) {
    const output = join(workspace, repo + '-pack');
    mkdirSync(output);
    const args = ['pack', '--offline', '--ignore-scripts', '--silent', '--pack-destination', output,
        '--cache', join(workspace, 'npm-cache')];
    if (process.env.npm_execpath) runIn(source, process.env.npm_execpath, ...args);
    else execFileSync('npm', args, { cwd: source, stdio: 'inherit' });
    const archives = readdirSync(output).filter(name => name.endsWith('.tgz'));
    assert.equal(archives.length, 1);
    const file = join(output, archives[0]);
    console.log(repo, 'tarball SHA-256', createHash('sha256').update(readFileSync(file)).digest('hex'));
    // GNU tar accepts neither a `D:\...` destination nor backslashes, so pass a POSIX path
    // relative to the pack directory. Both bsdtar and GNU tar read that the same way.
    const into = relative(output, dest).replaceAll('\\', '/');
    execFileSync('tar', ['-xf', archives[0], '--strip-components=1', '-C', into], { cwd: output });
}

function pinnedSource(repo, sha) {
    const checkout = join(parent, repo);
    const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
    const changed = git('diff', '--name-only', sha, '--', 'src', 'package.json', 'package-lock.json',
        'tsup.config.ts', 'tests/vectors', 'tests/fixtures', 'schemas', 'i18n.json', 'validationRules.json');
    if (!changed) return checkout;

    // A work in progress in a sibling must neither affect the vectors nor be reset.
    const dir = join(workspace, repo);
    mkdirSync(dir);
    git('archive', '--output', join(dir, 'source.tar'), sha);
    execFileSync('tar', ['-xf', 'source.tar'], { cwd: dir });
    const dependencies = JSON.parse(readFileSync(join(dir, 'package-lock.json'))).packages;
    for (const [path, dependency] of Object.entries(dependencies)) {
        if (!path || dependency.optional) continue;
        const installed = JSON.parse(readFileSync(join(checkout, path, 'package.json')));
        assert.equal(installed.version, dependency.version, repo + ' toolchain mismatch at ' + path);
    }
    cpSync(join(checkout, 'node_modules'), join(dir, 'node_modules'), { recursive: true });
    const tsup = join(dir, 'node_modules/tsup/dist/cli-default.js');
    runIn(dir, tsup);
    if (repo === 'ChargyCore.TS')
        runIn(dir, tsup, 'src/index.ts', '--no-config', '--tsconfig', 'tsconfig.build.json', '--format', 'esm', '--dts-only');
    else
        runIn(dir, join(dir, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.build.json', '--emitDeclarationOnly');
    return dir;
}

try {
    const lock = JSON.parse(readFileSync(join(root, 'package-lock.json')));
    const sources = new Map();
    for (const [repo, sha, bundles] of pins) {
        const source = pinnedSource(repo, sha);
        sources.set(repo, source);
        const { name, version } = JSON.parse(readFileSync(join(source, 'package.json')));
        const dest = join(gui, 'node_modules', name);
        mkdirSync(dest, { recursive: true });
        unpackDependency(repo, source, dest);
        lock.packages['node_modules/' + name] = { version };
        for (const file of bundles) {
            const bundle = join(dest, 'dist', file);
            const map = JSON.parse(readFileSync(bundle + '.map'));
            let count = 0;
            for (const [index, path] of map.sources.entries()) {
                if (!path.includes('/src/') || path.includes('node_modules')) continue;
                const src = resolve(source, 'dist', dirname(file), path);
                assert.ok(map.sourcesContent[index].replaceAll('\r\n', '\n') === readFileSync(src, 'utf8').replaceAll('\r\n', '\n'),
                    'Rebuild stale ' + src);
                count++;
            }
            assert.ok(count > 0, 'No embedded sources for ' + file);
            console.log(repo, sha, file, 'SHA-256', createHash('sha256').update(readFileSync(bundle)).digest('hex'));
        }
    }
    for (const item of ['src', 'tests', 'scripts', 'images', 'documentation', 'package.json',
        'eslint.config.js', 'tsconfig.json', 'tsconfig.build.json', 'vitest.config.ts', 'README.md', 'LICENSE', 'CHANGELOG.md', 'SECURITY.md'])
        cpSync(join(root, item), join(gui, item), { recursive: true });
    writeFileSync(join(gui, 'package-lock.json'), JSON.stringify(lock, null, 2));
    verify(sources);
} finally {
    rmSync(workspace, { recursive: true, force: true });
}

function verify(sources) {
    run('scripts/tsc.mjs', '--noEmit');
    run('scripts/tsc.mjs', '-p', 'tsconfig.build.json');
    run('node_modules/eslint/bin/eslint.js', 'src', 'tests', '--max-warnings=0');
    run(join(gui, 'scripts/sync-core-assets.mjs'));
    run('node_modules/vitest/vitest.mjs', 'run', '--pool=threads', '--coverage');
    run(join(gui, 'scripts/test-packed-consumer.mjs'), join(sources.get('WWCP_POI.TS'), 'tests', 'vectors'),
        join(sources.get('ChargyCore.TS'), 'tests', 'fixtures'), ...(process.argv.includes('--browser') ? ['--browser'] : []));
}
