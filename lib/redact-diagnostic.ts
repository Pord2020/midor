const SECRET_ASSIGNMENT = /\b(api[_-]?key|authorization|token|secret|password)\b\s*[:=]\s*[^\s,;]+/gi
const ABSOLUTE_PATH = /(?:\/Users|\/home|\/var|\/private|[A-Za-z]:\\)[^\s"']+/g

export function redactDiagnostic(error: unknown): string {
  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  return raw
    .replace(SECRET_ASSIGNMENT, '$1=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._~-]+/gi, 'Bearer [REDACTED]')
    .replace(ABSOLUTE_PATH, '[LOCAL_PATH]')
    .slice(0, 800)
}
