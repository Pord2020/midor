#!/usr/bin/env node

// A local one-architecture manifest can become a broken `latest.json` for
// another Mac. Only release-desktop.yml may assemble the two-architecture
// manifest from its verified artifacts.
console.error(
  'desktop:release-manifest está deshabilitado. latest.json se genera únicamente en Release Desktop con Intel y Apple Silicon verificados.',
)
process.exit(2)
