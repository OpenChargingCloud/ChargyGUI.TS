import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir       = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const artifactsDir  = path.join(rootDir, "artifacts");
const checksumsOnly = process.argv.includes("--checksums-only");
const pkg           = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8"));

function npm(args, capture = false) {
    const options = { cwd: rootDir, stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit", encoding: "utf8" };
    if (process.env.npm_execpath)
        return execFileSync(process.execPath, [process.env.npm_execpath, ...args], options);
    if (process.platform === "win32")
        return execFileSync("cmd.exe", ["/d", "/c", "npm", ...args], options);
    return execFileSync("npm", args, options);
}

function digests(file) {
    const bytes = readFileSync(file);
    return {
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        sha512: createHash("sha512").update(bytes).digest("hex")
    };
}

// Both passes pack into private directories. Keep the verified final archive for release.
function pack(directory) {
    mkdirSync(directory);
    npm(["pack", "--ignore-scripts", "--json", "--pack-destination", directory], true);
    const [filename] = readdirSync(directory);
    const archive = path.join(directory, filename);
    // Extract from inside the directory: a Windows drive letter in the path would make GNU tar treat it as a remote host.
    execFileSync("tar", ["-xzf", filename], { cwd: directory });
    const files = new Map();
    const root = path.join(directory, "package");
    const members = readdirSync(root, { recursive: true, withFileTypes: true })
        .filter(member => member.isFile())
        .map(member => path.relative(root, path.join(member.parentPath, member.name)).split(path.sep).join("/"))
        .sort();
    for (const member of members)
        files.set(member, digests(path.join(root, member)));
    return { filename, archive, digest: digests(archive), files };
}

mkdirSync(artifactsDir, { recursive: true });
const temporary = mkdtempSync(path.join(tmpdir(), "chargy-pack-"));
let release;
try {
    if (!checksumsOnly || !existsSync(path.join(rootDir, "dist", "index.js")))
        npm(["run", "build"]);
    release = pack(path.join(temporary, "first"));
    if (!checksumsOnly) {
        npm(["run", "build"]);
        const second = pack(path.join(temporary, "second"));
        if (release.digest.sha512 !== second.digest.sha512) {
            const paths = new Set([...release.files.keys(), ...second.files.keys()]);
            const changed = [...paths].filter(name => release.files.get(name)?.sha512 !== second.files.get(name)?.sha512);
            throw new Error("Packed builds differ: " + (changed.join(", ") || "archive metadata or compression"));
        }
        release = second;
        console.log("Both packed builds are byte-for-byte identical.");
    }
    copyFileSync(release.archive, path.join(artifactsDir, release.filename));
} finally {
    rmSync(temporary, { recursive: true, force: true });
}
const finalHashes = release.files;
const archivePath = "artifacts/" + release.filename;


const sha256Lines = [];
const sha512Lines = [];
const manifestFiles = {};

for (const [rel, info] of finalHashes.entries()) {
    sha256Lines.push(`${info.sha256}  ${rel}`);
    sha512Lines.push(`${info.sha512}  ${rel}`);
    manifestFiles[rel] = info;
}

const sha256Path   = path.join(artifactsDir, "SHA256SUMS.txt");
sha256Lines.push(`${release.digest.sha256}  ${archivePath}`);
sha512Lines.push(`${release.digest.sha512}  ${archivePath}`);
const sha512Path   = path.join(artifactsDir, "SHA512SUMS.txt");
const manifestPath = path.join(artifactsDir, "build-manifest.json");

writeFileSync(sha256Path, sha256Lines.join("\n") + "\n", "utf8");
writeFileSync(sha512Path, sha512Lines.join("\n") + "\n", "utf8");
writeFileSync(manifestPath, JSON.stringify({
    package:      pkg.name,
    version:      pkg.version,
    nodeVersion:  process.version,
    reproducible: !checksumsOnly,
    archive:      { path: archivePath, ...release.digest },
    fileCount:    finalHashes.size,
    files:        manifestFiles
}, null, 2) + "\n", "utf8");

console.log(`Wrote checksum manifests (${finalHashes.size} files):`);
console.log(`  - ${path.relative(rootDir, sha256Path)}`);
console.log(`  - ${path.relative(rootDir, sha512Path)}`);
console.log(`  - ${path.relative(rootDir, manifestPath)}`);
