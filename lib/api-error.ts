import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { UsageBudgetExceededError } from '@/lib/usage-budget'
import { redactDiagnostic } from '@/lib/redact-diagnostic'

export { redactDiagnostic } from '@/lib/redact-diagnostic'

export function internalApiError(
  context: string,
  error: unknown,
  message = 'No pudimos completar la operación. Intenta nuevamente.',
  status = 500,
): NextResponse {
  const correlationId = randomUUID()
  console.error(`[${context}] id=${correlationId} ${redactDiagnostic(error)}`)

  if (error instanceof UsageBudgetExceededError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        kind: error.kind,
        limit: error.limit,
        correlationId,
      },
      { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '3600' } },
    )
  }

  return NextResponse.json(
    { error: message, code: 'internal_error', correlationId },
    { status, headers: { 'Cache-Control': 'no-store' } },
  )
}
