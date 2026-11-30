#!/usr/bin/env node
// Retained as a fail-closed compatibility shim. Standalone probes bypassed the
// durable application budget and could spend an arbitrary provider quota.
console.error(
  'llm:probe está deshabilitado: usa Ajustes → Probar conexión dentro de Midor, donde aplican presupuesto, rate limit y logs redactados.',
)
process.exit(2)
