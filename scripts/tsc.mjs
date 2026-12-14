// Both compiler versions expose a "tsc" binary. Resolve the native compiler
// explicitly, including when a packed consumer runs from another directory.
await import(new URL('bin/tsc', import.meta.resolve('typescript7/package.json')).href);
