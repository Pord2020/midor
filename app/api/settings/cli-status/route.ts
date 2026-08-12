import { NextResponse } from 'next/server'
import prisma from '@/lib/db'
import { getCliAvailability } from '@/lib/claude-cli-auth'
import { getCodexCliAvailability } from '@/lib/codex-cli'

export async function GET(): Promise<NextResponse> {
  const experimentalEnabled = process.env.MIDOR_ENABLE_EXPERIMENTAL_CLI === '1'
  const [claudeAvailable, codexAvailable] = experimentalEnabled
    ? await Promise.all([getCliAvailability(), getCodexCliAvailability()])
    : [false, false]

  // Read provider directly from DB (not cached) — this endpoint is called
  // right after the user toggles the provider, so it must be fresh.
  const providerSetting = await prisma.setting.findUnique({ where: { key: 'aiProvider' } })
  const provider = ['openai', 'anthropic', 'xai', 'gemini'].includes(providerSetting?.value ?? '')
    ? providerSetting!.value
    : 'anthropic'

  return NextResponse.json({
    available: claudeAvailable,
    experimentalEnabled,
    mode: claudeAvailable ? 'experimental-cli' : 'api-key',
    codex: { available: codexAvailable, experimentalEnabled },
    provider,
  })
}
