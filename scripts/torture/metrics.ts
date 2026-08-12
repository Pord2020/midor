/**
 * Lightweight timing / percentile metrics for torture runs.
 */

export type Percentiles = {
  count: number
  min: number
  max: number
  mean: number
  p50: number
  p95: number
  p99: number
}

export class Timer {
  private _samples: number[] = []
  private t0 = 0

  start(): void {
    this.t0 = performance.now()
  }

  stop(): number {
    const ms = performance.now() - this.t0
    this._samples.push(ms)
    return ms
  }

  record(ms: number): void {
    this._samples.push(ms)
  }

  async measure<T>(fn: () => Promise<T> | T): Promise<T> {
    this.start()
    try {
      return await fn()
    } finally {
      this.stop()
    }
  }

  percentiles(): Percentiles {
    const s = [...this._samples].sort((a, b) => a - b)
    if (!s.length) {
      return { count: 0, min: 0, max: 0, mean: 0, p50: 0, p95: 0, p99: 0 }
    }
    const sum = s.reduce((a, b) => a + b, 0)
    const at = (p: number) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]!
    return {
      count: s.length,
      min: s[0]!,
      max: s[s.length - 1]!,
      mean: sum / s.length,
      p50: at(0.5),
      p95: at(0.95),
      p99: at(0.99),
    }
  }

  reset(): void {
    this._samples = []
  }

  get samples(): readonly number[] {
    return this._samples
  }
}

export type ScenarioResult = {
  name: string
  ok: boolean
  durationMs: number
  details?: Record<string, unknown>
  error?: string
  metrics?: Record<string, Percentiles | number | string>
}

export function formatPercentiles(p: Percentiles): string {
  return `n=${p.count} min=${p.min.toFixed(1)} p50=${p.p50.toFixed(1)} p95=${p.p95.toFixed(1)} p99=${p.p99.toFixed(1)} max=${p.max.toFixed(1)} mean=${p.mean.toFixed(1)} ms`
}
