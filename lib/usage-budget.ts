import prisma from '@/lib/db'

export type UsageKind = 'ai_requests' | 'ai_output_tokens' | 'x_api_requests' | 'x_security_requests'

const DEFAULT_LIMITS: Record<UsageKind, number> = {
  ai_requests: 250,
  ai_output_tokens: 250_000,
  x_api_requests: 500,
  // Reserved exclusively for explicit revoke/disconnect operations so a user
  // can still invalidate a token after exhausting the normal X allowance.
  x_security_requests: 10,
}

const MAX_PER_RESERVATION: Record<UsageKind, number> = {
  ai_requests: 1,
  ai_output_tokens: 8_192,
  // OAuth callback reserves exchange + users/me atomically.
  x_api_requests: 2,
  x_security_requests: 1,
}

const ENV_BY_KIND: Record<UsageKind, string> = {
  ai_requests: 'MIDOR_AI_DAILY_REQUEST_LIMIT',
  ai_output_tokens: 'MIDOR_AI_DAILY_OUTPUT_TOKEN_LIMIT',
  x_api_requests: 'MIDOR_X_DAILY_REQUEST_LIMIT',
  x_security_requests: 'MIDOR_X_DAILY_SECURITY_REQUEST_LIMIT',
}

export class UsageBudgetExceededError extends Error {
  readonly code = 'usage_budget_exceeded'

  constructor(
    public readonly kind: UsageKind,
    public readonly limit: number,
    public readonly used: number,
  ) {
    super('Se alcanzó el límite diario de consumo configurado en Midor.')
    this.name = 'UsageBudgetExceededError'
  }
}

export function usageLimit(kind: UsageKind, env: Readonly<Record<string, string | undefined>> = process.env): number {
  const parsed = Number(env[ENV_BY_KIND[kind]])
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : DEFAULT_LIMITS[kind]
}

export function validateReservation(kind: UsageKind, units: number, limit = usageLimit(kind)): void {
  if (!Number.isSafeInteger(units) || units < 1 || units > MAX_PER_RESERVATION[kind] || units > limit) {
    throw new UsageBudgetExceededError(kind, limit, 0)
  }
}

export function utcUsageDay(now = new Date()): string {
  return now.toISOString().slice(0, 10)
}

/**
 * Durable installation-wide reservation. We reserve requested output tokens,
 * not optimistic estimates, before contacting a paid provider.
 */
export async function reserveUsage(
  kind: UsageKind,
  units: number,
  operation: string,
  now = new Date(),
): Promise<{ used: number; limit: number; remaining: number }> {
  const limit = usageLimit(kind)
  validateReservation(kind, units, limit)
  const key = `usage:${utcUsageDay(now)}:${kind}`

  const changed = await prisma.$executeRaw`
    INSERT INTO "Setting" ("key", "value") VALUES (${key}, ${String(units)})
    ON CONFLICT("key") DO UPDATE SET "value" = CAST(CAST("value" AS INTEGER) + ${units} AS TEXT)
    WHERE CAST("value" AS INTEGER) + ${units} <= ${limit}
  `
  const row = await prisma.setting.findUnique({ where: { key } })
  const used = Number(row?.value ?? 0)
  if (changed === 0 || !Number.isSafeInteger(used) || used > limit) {
    throw new UsageBudgetExceededError(kind, limit, Number.isFinite(used) ? used : limit)
  }

  if (used >= Math.ceil(limit * 0.8)) {
    const alertKey = `usage-alert:${key}`
    const alert = await prisma.setting.upsert({
      where: { key: alertKey },
      create: { key: alertKey, value: `${operation}:${used}` },
      update: { value: `${operation}:${used}` },
    })
    if (alert.value.endsWith(`:${used}`)) {
      console.warn(`[usage-budget] ${kind} reached ${used}/${limit}`)
    }
  }

  return { used, limit, remaining: limit - used }
}
