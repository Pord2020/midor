#!/usr/bin/env node

// Public release is deliberately single-path. The GitHub tag workflow builds
// both macOS architectures from the exact green SHA, verifies Developer ID and
// notarization, assembles latest.json, and refuses reused tags/releases.
console.error(
  'desktop:release no publica localmente. Usa el workflow Release Desktop después de CI y Canary verdes para el SHA exacto de main.',
)
process.exit(2)
