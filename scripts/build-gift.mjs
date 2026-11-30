#!/usr/bin/env node

/**
 * Historical compatibility command.
 * A reusable provider key inside a DMG is extractable by design, so this
 * release shape is intentionally unavailable.
 */

if (process.env.MIDOR_BUNDLE_XAI_KEY?.trim()) {
  console.error('SECURITY BLOCK: Midor never embeds provider keys in a DMG.')
} else {
  console.error('Gift builds were retired. Build the standard BYOK desktop release instead.')
}
process.exit(2)
