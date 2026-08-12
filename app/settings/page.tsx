'use client'

import { useState, useEffect, useCallback } from 'react'
import {
  Eye,
  EyeOff,
  Download,
  Check,
  AlertCircle,
  Key,
  Database,
  Info,
  Trash2,
  Shield,
  ExternalLink,
  ChevronDown,
  Terminal,
  Loader2,
  X,
  RefreshCw,
} from 'lucide-react'
import AppUpdater from '@/components/app-updater'

const ANTHROPIC_MODELS = [
  { value: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5', description: 'Fast & Cheap' },
  { value: 'claude-sonnet-4-6', label: 'Sonnet 4.6', description: 'Smart & Balanced' },
  { value: 'claude-opus-4-6', label: 'Opus 4.6', description: 'Most Capable' },
]

const OPENAI_MODELS = [
  { value: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', description: 'Fast & Cheap' },
  { value: 'gpt-4.1', label: 'GPT-4.1', description: 'Most Capable' },
  { value: 'gpt-4.1-nano', label: 'GPT-4.1 Nano', description: 'Fastest' },
  { value: 'o4-mini', label: 'o4-mini', description: 'Reasoning (mini)' },
  { value: 'o3', label: 'o3', description: 'Reasoning' },
]

const GEMINI_MODELS = [
  { value: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', description: 'Multimodal recomendado' },
  { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', description: 'Capaz y estable' },
  { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', description: 'Rápido y económico' },
]


interface Toast {
  type: 'success' | 'error'
  message: string
}

function ToastAlert({ toast }: { toast: Toast }) {
  return (
    <div
      className={`flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium border ${
        toast.type === 'success'
          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
          : 'bg-red-500/10 text-red-400 border-red-500/20'
      }`}
    >
      {toast.type === 'success' ? <Check size={15} className="shrink-0" /> : <AlertCircle size={15} className="shrink-0" />}
      {toast.message}
    </div>
  )
}

interface SectionProps {
  icon: React.ComponentType<{ size?: number; className?: string }>
  title: string
  description: string
  children: React.ReactNode
  variant?: 'default' | 'danger'
}

function Section({ icon: Icon, title, description, children, variant = 'default' }: SectionProps) {
  const isDanger = variant === 'danger'
  return (
    <div
      className={`glass-card p-6 transition-all duration-200 ${
        isDanger
          ? 'border border-red-700/60 hover:border-red-600/70'
          : 'border border-[var(--apple-separator)] hover:border-[var(--glass-border)]'
      }`}
    >
      <div className="flex items-start gap-3 mb-5">
        <div
          className={`p-2.5 rounded-xl shrink-0 ${
            isDanger ? 'bg-red-800/40' : 'bg-[var(--apple-blue)]/12'
          }`}
        >
          <Icon size={16} className={isDanger ? 'text-red-500' : 'text-[var(--apple-blue)]'} />
        </div>
        <div>
          <h2 className={`text-base font-semibold ${isDanger ? 'text-red-400' : 'text-zinc-100'}`}>
            {title}
          </h2>
          <p className="text-sm text-zinc-500 mt-0.5 leading-relaxed">{description}</p>
        </div>
      </div>
      {children}
    </div>
  )
}

function ApiKeyField({
  label,
  placeholder,
  fieldKey,
  hint,
  docHref,
  onToast,
  testProvider,
}: {
  label: string
  placeholder: string
  fieldKey: 'anthropicApiKey' | 'openaiApiKey' | 'xaiApiKey' | 'geminiApiKey'
  hint: string
  docHref: string
  onToast: (t: Toast) => void
  testProvider?: string
}) {
  const [key, setKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [savedMasked, setSavedMasked] = useState<string | null>(null)
  const [testState, setTestState] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle')
  const [testError, setTestError] = useState('')

  // Load existing saved key status on mount
  useEffect(() => {
    fetch('/api/settings')
      .then((r) => r.json())
      .then((d: Record<string, unknown>) => {
        const hasKeyField =
          fieldKey === 'openaiApiKey'
            ? 'hasOpenaiKey'
            : fieldKey === 'xaiApiKey'
              ? 'hasXaiKey'
              : fieldKey === 'geminiApiKey'
                ? 'hasGeminiKey'
                : 'hasAnthropicKey'
        const hasKey = d[hasKeyField]
        const masked = d[fieldKey] as string | null
        if (hasKey && masked) setSavedMasked(masked)
      })
      .catch(() => {})
  }, [fieldKey])

  async function handleSave() {
    if (!key.trim()) {
      onToast({ type: 'error', message: 'Por favor ingresa una clave API' })
      return
    }
    setSaving(true)
    setTestState('idle')
    try {
      if (testProvider) {
        setTestState('testing')
        const testRes = await fetch('/api/settings/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: testProvider, candidateKey: key.trim() }),
        })
        const tested = await testRes.json() as { working?: boolean; error?: string }
        if (!tested.working) throw new Error(tested.error ?? 'La prueba de clave falló')
      }
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [fieldKey]: key.trim() }),
      })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        throw new Error(data.error ?? 'Error al guardar')
      }
      setSavedMasked(key.trim().slice(0, 6) + '••••••••' + key.trim().slice(-4))
      setKey('')
      setTestState(testProvider ? 'ok' : 'idle')
      onToast({ type: 'success', message: `${label} probada y guardada correctamente` })
    } catch (err) {
      onToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Error al guardar la clave API',
      })
    } finally {
      setSaving(false)
    }
  }

  async function handleRemove() {
    setRemoving(true)
    try {
      const res = await fetch('/api/settings', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: fieldKey }),
      })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        throw new Error(data.error ?? 'Error al eliminar')
      }
      setSavedMasked(null)
      setTestState('idle')
      onToast({ type: 'success', message: `${label} eliminada` })
    } catch (err) {
      onToast({ type: 'error', message: err instanceof Error ? err.message : 'Error al eliminar la clave' })
    } finally {
      setRemoving(false)
    }
  }

  async function handleTest() {
    if (!testProvider) return
    setTestState('testing')
    setTestError('')
    try {
      const res = await fetch('/api/settings/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: testProvider }),
      })
      const data = await res.json() as { working: boolean; error?: string }
      if (data.working) {
        setTestState('ok')
        onToast({ type: 'success', message: `${label} está funcionando` })
      } else {
        setTestState('fail')
        setTestError(data.error ?? 'La prueba de clave falló')
      }
    } catch {
      setTestState('fail')
      setTestError('Error de conexión')
    }
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 min-w-0">
        <p className="text-sm font-medium text-zinc-300 shrink-0">{label}</p>
        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
          {savedMasked && (
            <span className="flex items-center gap-1.5 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-lg min-w-0 overflow-hidden">
              <Check size={11} className="shrink-0" /> <span className="shrink-0">Guardada:</span> <span className="font-mono truncate">{savedMasked}</span>
            </span>
          )}
          {savedMasked && (
            <button
              onClick={() => void handleRemove()}
              disabled={removing}
              className="shrink-0 text-xs text-red-500/70 hover:text-red-400 transition-colors disabled:opacity-50"
              title="Eliminar clave guardada"
            >
              {removing ? 'Eliminando…' : 'Eliminar'}
            </button>
          )}
          {testProvider && savedMasked && testState === 'idle' && (
            <button
              onClick={() => void handleTest()}
              className="shrink-0 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
            >
              Probar
            </button>
          )}
          {testState === 'testing' && (
            <span className="flex items-center gap-1 text-xs text-zinc-400 shrink-0">
              <Loader2 size={11} className="animate-spin" /> Probando…
            </span>
          )}
          {testState === 'ok' && (
            <span className="flex items-center gap-1 text-xs text-emerald-400 shrink-0">
              <Check size={11} /> Funcionando
            </span>
          )}
          {testState === 'fail' && (
            <span className="flex items-center gap-1 text-xs text-red-400 shrink-0" title={testError}>
              <X size={11} /> {testError.slice(0, 30) || 'Failed'}
            </span>
          )}
        </div>
      </div>
      <div className="flex gap-2.5">
        <div className="relative flex-1">
          <input
            type={showKey ? 'text' : 'password'}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void handleSave()}
            placeholder={savedMasked ? 'Ingresa una nueva clave para reemplazar…' : placeholder}
            className="w-full px-3.5 py-2.5 rounded-[12px] glass-thin text-zinc-100 placeholder:text-zinc-500 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--apple-blue)]/35 focus:border-transparent focus:ring-1 focus:ring-indigo-500/20 transition-all duration-200 pr-10 font-mono"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 transition-colors"
            aria-label={showKey ? 'Ocultar clave' : 'Mostrar clave'}
          >
            {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>
        <button
          onClick={() => void handleSave()}
          disabled={saving}
          className="apple-btn apple-btn-primary disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
        >
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
      <div className="flex items-center justify-between">
        <p className="text-xs text-zinc-600">{hint}</p>
        <a
          href={docHref}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 text-xs text-indigo-500 hover:text-[var(--apple-blue)] transition-colors"
        >
          Obtener clave <ExternalLink size={11} />
        </a>
      </div>
    </div>
  )
}

function ModelSelector({
  models,
  settingKey,
  defaultValue,
  onToast,
}: {
  models: { value: string; label: string; description: string }[]
    settingKey: 'anthropicModel' | 'openaiModel' | 'xaiModel' | 'geminiModel'
  defaultValue: string
  onToast: (t: Toast) => void
}) {
  const [value, setValue] = useState(defaultValue)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    fetch('/api/settings')
      .then((r) => r.json())
      .then((d) => { if (d[settingKey]) setValue(d[settingKey] as string) })
      .catch(() => {})
  }, [settingKey])

  async function handleChange(newVal: string) {
    setValue(newVal)
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [settingKey]: newVal }),
      })
      if (!res.ok) throw new Error('Failed')
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch {
      onToast({ type: 'error', message: 'Error al guardar la preferencia de modelo' })
    }
  }

  const selected = models.find((m) => m.value === value) ?? models[0]

  return (
    <>
      <div className="flex items-center gap-2 mt-2.5">
        <label
          htmlFor={`${settingKey}-select`}
          className="text-xs text-zinc-500 shrink-0"
        >
          Modelo:
        </label>
        <div className="relative flex-1">
          <select
            id={`${settingKey}-select`}
            value={value}
            onChange={(e) => void handleChange(e.target.value)}
            className="w-full appearance-none pl-3 pr-8 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--apple-blue)]/35 focus:border-transparent transition-colors cursor-pointer"
          >
            {models.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label} — {m.description}
              </option>
            ))}
            {!models.some((m) => m.value === value) && (
              <option value={value}>{value} — desde MIDOR_LLM_MODEL</option>
            )}
          </select>
          <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
        </div>
        {saved && (
          <span className="flex items-center gap-1 text-xs text-emerald-400 shrink-0">
            <Check size={12} /> Guardado
          </span>
        )}
        {!saved && selected && (
          <span className="text-xs text-zinc-600 shrink-0 hidden sm:block">{selected.description}</span>
        )}
      </div>
      {value === 'claude-opus-4-6' && (
        <p className="text-xs text-amber-500/80 mt-1.5">
          Opus es lento con 20 trabajadores en paralelo — considera Sonnet o Haiku para categorización masiva más rápida.
        </p>
      )}
    </>
  )
}

interface CliStatus {
  available: boolean
  experimentalEnabled?: boolean
}

function ClaudeCliStatusBox() {
  const [status, setStatus] = useState<CliStatus | null>(null)

  useEffect(() => {
    fetch('/api/settings/cli-status')
      .then((r) => r.json())
      .then((d: CliStatus) => setStatus(d))
      .catch(() => setStatus({ available: false }))
  }, [])

  if (status === null) return null // loading — don't flash UI

  if (status.available) {
    return (
      <div className="flex gap-3 p-3.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20 mb-5">
        <Check size={15} className="text-emerald-400 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-emerald-300">
            Claude CLI local disponible (experimental)
          </p>
          <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
            Sólo algunas tareas admiten este puente local. No es SSO de Midor, no garantiza cobertura completa y no reemplaza una clave API para todas las funciones.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex gap-3 p-3.5 rounded-xl bg-zinc-800/60 border border-zinc-700 mb-5">
      <Terminal size={15} className="text-zinc-400 shrink-0 mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-zinc-200">CLI local desactivada por seguridad</p>
        <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
          La clave API BYOK es el camino compatible con todas las funciones. El puente CLI requiere activación explícita con <code className="font-mono">MIDOR_ENABLE_EXPERIMENTAL_CLI=1</code>.
        </p>
      </div>
    </div>
  )
}

function CodexCliStatusBox() {
  const [status, setStatus] = useState<{ available: boolean; experimentalEnabled?: boolean } | null>(null)

  useEffect(() => {
    fetch('/api/settings/cli-status')
      .then((r) => r.json())
      .then((d: { codex?: { available: boolean; experimentalEnabled?: boolean } }) => setStatus(d.codex ?? { available: false }))
      .catch(() => setStatus({ available: false }))
  }, [])

  if (status === null) return null

  if (status.available) {
    return (
      <div className="flex gap-3 p-3.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20 mb-5">
        <Check size={15} className="text-emerald-400 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-emerald-300">
            Codex CLI local disponible (experimental)
          </p>
          <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
            Sólo algunas tareas admiten este puente local. No es un login general de OpenAI para Midor y no reemplaza una clave API para cobertura completa.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex gap-3 p-3.5 rounded-xl bg-zinc-800/60 border border-zinc-700 mb-5">
      <Terminal size={15} className="text-zinc-400 shrink-0 mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-zinc-200">CLI local desactivada por seguridad</p>
        <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
          La clave API BYOK es el camino compatible con todas las funciones. El puente CLI requiere activación explícita con <code className="font-mono">MIDOR_ENABLE_EXPERIMENTAL_CLI=1</code>.
        </p>
      </div>
    </div>
  )
}

type AIProvider = 'xai' | 'anthropic' | 'openai' | 'gemini'

const XAI_MODELS = [
  { value: 'grok-4.5', label: 'Grok 4.5', description: 'Texto e imagen' },
]

function ProviderToggle({ value, onChange }: { value: AIProvider; onChange: (v: AIProvider) => void }) {
  const opts: { id: AIProvider; label: string; active: string }[] = [
    { id: 'xai', label: 'xAI (Grok)', active: 'bg-violet-600 text-[var(--apple-label)] shadow-sm' },
    { id: 'anthropic', label: 'Anthropic', active: 'bg-indigo-600 text-[var(--apple-label)] shadow-sm' },
    { id: 'openai', label: 'OpenAI', active: 'bg-emerald-600 text-[var(--apple-label)] shadow-sm' },
    { id: 'gemini', label: 'Gemini', active: 'bg-blue-600 text-[var(--apple-label)] shadow-sm' },
  ]
  return (
    <div className="flex items-center gap-1 p-1 rounded-[12px] glass-thin mb-5">
      {opts.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className={`flex-1 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
            value === o.id ? o.active : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function ApiKeySection({ onToast }: { onToast: (t: Toast) => void }) {
  const [provider, setProvider] = useState<AIProvider | null>(null)
  const [envXai, setEnvXai] = useState(false)
  const [envCompatible, setEnvCompatible] = useState(false)
  const [envGemini, setEnvGemini] = useState(false)
  const [envOpenai, setEnvOpenai] = useState(false)
  const [envAnthropic, setEnvAnthropic] = useState(false)

  useEffect(() => {
    fetch('/api/settings')
      .then((r) => r.json())
      .then((d: { provider?: string; envXaiConfigured?: boolean; envGeminiConfigured?: boolean; envOpenaiConfigured?: boolean; envAnthropicConfigured?: boolean; compatibleEnvConfigured?: boolean }) => {
        if (d.provider === 'openai') setProvider('openai')
        else if (d.provider === 'anthropic') setProvider('anthropic')
        else if (d.provider === 'gemini') setProvider('gemini')
        else setProvider('xai')
        setEnvXai(!!d.envXaiConfigured)
        setEnvCompatible(!!d.compatibleEnvConfigured)
        setEnvGemini(!!d.envGeminiConfigured)
        setEnvOpenai(!!d.envOpenaiConfigured)
        setEnvAnthropic(!!d.envAnthropicConfigured)
      })
      .catch(() => setProvider('xai'))
  }, [])

  async function handleProviderChange(newProvider: AIProvider) {
    const prev = provider
    setProvider(newProvider)
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: newProvider }),
      })
      if (!res.ok) throw new Error('Error al guardar el proveedor')
      const labels: Record<AIProvider, string> = {
        xai: 'xAI Grok',
        openai: 'OpenAI',
        anthropic: 'Anthropic',
        gemini: 'Google Gemini',
      }
      onToast({ type: 'success', message: `Cambiado a ${labels[newProvider]}` })
    } catch {
      setProvider(prev)
      onToast({ type: 'error', message: 'Error al guardar la preferencia de proveedor' })
    }
  }

  if (provider === null) {
    return (
      <Section
        icon={Key}
        title="Proveedor de IA"
        description="El proveedor activo puede venir de la configuración local o de un gateway OpenAI-compatible."
      >
        <div className="flex items-center gap-2 text-sm text-zinc-500">
          <Loader2 size={14} className="animate-spin" /> Cargando configuración…
        </div>
      </Section>
    )
  }

  return (
    <Section
      icon={Key}
      title="Proveedor de IA"
      description="El proveedor activo puede venir de la configuración local o de un gateway OpenAI-compatible."
    >
      <ProviderToggle value={provider} onChange={(v) => void handleProviderChange(v)} />

      {provider === 'xai' && (
        <div className="space-y-5">
          {envXai && (
            <div className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">
              XAI_API_KEY detectada en el entorno local. No se almacena ni se elimina desde esta pantalla.
            </div>
          )}
          <div>
            <ApiKeyField
              label="xAI (Grok)"
              placeholder="xai-..."
              fieldKey="xaiApiKey"
              hint="Clave de console.x.ai. Opcional si ya está en .env.local."
              docHref="https://console.x.ai"
              onToast={onToast}
              testProvider="xai"
            />
            <ModelSelector
              models={XAI_MODELS}
              settingKey="xaiModel"
              defaultValue="grok-4.5"
              onToast={onToast}
            />
            <p className="text-xs text-zinc-500 mt-1.5">
              La clave API BYOK es compatible con todas las funciones de IA de Midor.
            </p>
          </div>
        </div>
      )}

      {provider === 'anthropic' && (
        <>
          {envAnthropic && (
            <div className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2 mb-4">
              ANTHROPIC_API_KEY detectada en el entorno local. No se almacena ni se elimina desde esta pantalla.
            </div>
          )}
          <ClaudeCliStatusBox />
          <div className="space-y-5">
            <div>
              <ApiKeyField
                label="Anthropic (Claude)"
                placeholder="sk-ant-api03-..."
                fieldKey="anthropicApiKey"
                hint="Usada para categorización con IA, búsqueda y análisis de imágenes."
                docHref="https://console.anthropic.com"
                onToast={onToast}
                testProvider="anthropic"
              />
              <ModelSelector
                models={ANTHROPIC_MODELS}
                settingKey="anthropicModel"
                defaultValue="claude-haiku-4-5-20251001"
                onToast={onToast}
              />
            </div>
          </div>
        </>
      )}

      {provider === 'openai' && (
        <>
          {envOpenai && !envCompatible && (
            <div className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2 mb-4">
              OPENAI_API_KEY detectada en el entorno local. No se almacena ni se elimina desde esta pantalla.
            </div>
          )}
          {envCompatible && (
            <div className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">
              Gateway OpenAI-compatible detectado. Midor usará <code className="font-mono">MIDOR_LLM_BASE_URL</code>, su key y el modelo definido en <code className="font-mono">MIDOR_LLM_MODEL</code>.
            </div>
          )}
          <CodexCliStatusBox />
          <div className="space-y-5">
            <div>
              <ApiKeyField
                label="OpenAI"
                placeholder="sk-..."
                fieldKey="openaiApiKey"
                hint="Usada para categorización con IA, búsqueda y análisis de imágenes."
                docHref="https://platform.openai.com/api-keys"
                onToast={onToast}
                testProvider="openai"
              />
              <ModelSelector
                models={OPENAI_MODELS}
                settingKey="openaiModel"
                defaultValue="gpt-4.1-mini"
                onToast={onToast}
              />
            </div>
          </div>
        </>
      )}
      {provider === 'gemini' && (
        <div className="space-y-5">
          {envGemini && (
            <div className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">
              GEMINI_API_KEY detectada en el entorno local. No se almacena ni se elimina desde esta pantalla.
            </div>
          )}
          <ApiKeyField
            label="Google Gemini"
            placeholder="AIza..."
            fieldKey="geminiApiKey"
            hint="Clave BYOK de Google AI Studio. El consumo se carga al proyecto asociado a la clave."
            docHref="https://aistudio.google.com/apikey"
            onToast={onToast}
            testProvider="gemini"
          />
          <ModelSelector
            models={GEMINI_MODELS}
            settingKey="geminiModel"
            defaultValue="gemini-3.6-flash"
            onToast={onToast}
          />
        </div>
      )}
      <p className="text-xs text-zinc-600 mt-4">
        Una clave BYOK del proveedor activo cubre Ask, búsqueda, categorización, visión, aprendizaje y semanario. No es SSO: cada API tiene facturación y límites propios. Las claves quedan sólo en el almacenamiento local de Midor.
      </p>
    </Section>
  )
}

function ExportButton({
  label,
  href,
  description,
}: {
  label: string
  href: string
  description: string
}) {
  return (
    <button
      onClick={() => {
        window.location.href = href
      }}
      className="flex flex-col items-start gap-1 p-4 rounded-xl bg-zinc-800 hover:bg-zinc-750 border border-zinc-700 hover:border-[var(--glass-highlight)] transition-all duration-200 text-left group w-full"
    >
      <div className="flex items-center gap-2">
        <Download size={14} className="text-zinc-400 group-hover:text-zinc-200 transition-colors" />
        <span className="text-sm font-medium text-zinc-300 group-hover:text-zinc-100 transition-colors">
          {label}
        </span>
      </div>
      <p className="text-xs text-zinc-600">{description}</p>
    </button>
  )
}

function DataSection() {
  return (
    <Section
      icon={Database}
      title="Gestión de datos"
      description="Exporta el índice local (nodos + dominios). El vault Markdown no se toca."
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <ExportButton
          label="Exportar índice CSV"
          href="/api/export?type=csv"
          description="Nodos indexados en hoja de cálculo"
        />
        <ExportButton
          label="Exportar índice JSON"
          href="/api/export?type=json"
          description="Índice completo con metadatos"
        />
      </div>
    </Section>
  )
}

function DangerZoneSection({ onToast }: { onToast: (t: Toast) => void }) {
  const [confirming, setConfirming] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [cleared, setCleared] = useState(false)

  async function handleClearAll() {
    setClearing(true)
    try {
      const res = await fetch('/api/bookmarks', { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json() as { error?: string }
        throw new Error(data.error ?? 'Error al limpiar')
      }
      onToast({ type: 'success', message: 'Índice local vaciado (el vault no se toca)' })
      setConfirming(false)
      setCleared(true)
      setTimeout(() => setCleared(false), 3000)
      window.dispatchEvent(new CustomEvent('siftly:cleared'))
    } catch (err) {
      onToast({ type: 'error', message: err instanceof Error ? err.message : 'Error al vaciar el índice' })
    } finally {
      setClearing(false)
    }
  }

  return (
    <Section
      icon={Shield}
      title="Zona de peligro"
      description="Acciones irreversibles que afectan todos tus datos."
      variant="danger"
    >
      <div className="flex items-center justify-between p-4 rounded-xl bg-red-900/20 border border-red-800/40">
        <div>
          <p className="text-sm font-medium text-zinc-300">Vaciar índice local</p>
          <p className="text-xs text-zinc-500 mt-0.5">Borra la caché SQLite. El vault Obsidian no se elimina.</p>
        </div>
        {cleared ? (
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/20">
            <Check size={14} />
            Limpiado
          </div>
        ) : !confirming ? (
          <button
            onClick={() => setConfirming(true)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium text-red-400 bg-red-800/30 hover:bg-red-700/40 border border-red-700/50 hover:border-red-600/60 transition-all"
          >
            <Trash2 size={14} />
            Limpiar todo
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-400 mr-1">¿Estás seguro?</span>
            <button
              onClick={() => setConfirming(false)}
              disabled={clearing}
              className="px-3 py-2 rounded-lg text-xs font-medium text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
            >
              Cancelar
            </button>
            <button
              onClick={() => void handleClearAll()}
              disabled={clearing}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[var(--apple-label)] bg-red-600 hover:bg-red-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Trash2 size={12} />
              {clearing ? 'Eliminando…' : 'Sí, eliminar todo'}
            </button>
          </div>
        )}
      </div>
    </Section>
  )
}

function XOAuthSection({ onToast }: { onToast: (t: Toast) => void }) {
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [savedId, setSavedId] = useState<string | null>(null)
  const [savedSecret, setSavedSecret] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [conn, setConn] = useState<{
    status: string
    username: string | null
    name: string | null
    lastSync: string | null
    hasClientId: boolean
    costEstimate7d?: {
      estimatedRequests: number
      ownedReadUsdPerResource: number
      disclaimer: string
      docsUrl: string
    }
    costEstimate60d?: { estimatedRequests: number }
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [callbackUrl, setCallbackUrl] = useState('/api/import/x-oauth/callback')

  async function refreshStatus() {
    try {
      const res = await fetch('/api/import/x-oauth/status')
      const d = await res.json()
      setConn(d)
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    setCallbackUrl(`${window.location.origin}/api/import/x-oauth/callback`)
    fetch('/api/settings')
      .then((r) => r.json())
      .then((d: Record<string, unknown>) => {
        if (d.hasXOAuth && d.xOAuthClientId) setSavedId(d.xOAuthClientId as string)
        if (d.xOAuthClientSecret) setSavedSecret(d.xOAuthClientSecret as string)
      })
      .catch(() => {})
    void refreshStatus()
    const params = new URLSearchParams(window.location.search)
    if (params.get('x_oauth') === 'connected') {
      onToast({ type: 'success', message: 'Cuenta de X conectada' })
      void refreshStatus()
    } else if (params.get('x_oauth') === 'error') {
      onToast({ type: 'error', message: params.get('msg') || 'Error OAuth X' })
    }
  }, [onToast])

  async function handleSave() {
    if (!clientId.trim()) {
      onToast({ type: 'error', message: 'El Client ID es obligatorio' })
      return
    }
    setSaving(true)
    try {
      const payload: Record<string, string> = { xOAuthClientId: clientId.trim() }
      if (clientSecret.trim()) payload.xOAuthClientSecret = clientSecret.trim()
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string }
        throw new Error(data.error ?? 'Error al guardar')
      }
      setSavedId(clientId.trim().slice(0, 6) + '••••' + clientId.trim().slice(-4))
      if (clientSecret.trim()) setSavedSecret(clientSecret.trim().slice(0, 4) + '••••')
      setClientId('')
      setClientSecret('')
      onToast({ type: 'success', message: 'Credenciales X OAuth guardadas' })
      void refreshStatus()
    } catch (err) {
      onToast({ type: 'error', message: err instanceof Error ? err.message : 'Error al guardar' })
    } finally {
      setSaving(false)
    }
  }

  async function handleRemove() {
    try {
      await fetch('/api/settings', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'x_oauth_client_id' }),
      })
      await fetch('/api/settings', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'x_oauth_client_secret' }),
      })
      setSavedId(null)
      setSavedSecret(null)
      onToast({ type: 'success', message: 'Credenciales X OAuth eliminadas' })
    } catch (err) {
      onToast({ type: 'error', message: err instanceof Error ? err.message : 'Error al eliminar' })
    }
  }

  async function handleConnect() {
    setBusy(true)
    try {
      const res = await fetch('/api/import/x-oauth/start')
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo iniciar OAuth')
      if (data.url) window.location.href = data.url as string
    } catch (err) {
      onToast({ type: 'error', message: err instanceof Error ? err.message : 'Error' })
      setBusy(false)
    }
  }

  async function handleDisconnect() {
    setBusy(true)
    try {
      await fetch('/api/import/x-oauth/status', { method: 'DELETE' })
      onToast({ type: 'success', message: 'X desconectado' })
      await refreshStatus()
    } catch (err) {
      onToast({ type: 'error', message: err instanceof Error ? err.message : 'Error' })
    } finally {
      setBusy(false)
    }
  }

  const statusLabel =
    conn?.status === 'connected'
      ? 'Conectado'
      : conn?.status === 'error'
        ? 'Error'
        : conn?.status === 'connecting'
          ? 'Conectando…'
          : 'Desconectado'

  return (
    <Section
      icon={Shield}
      title="X (Twitter) OAuth 2.0"
      description="API oficial con PKCE. La importación por cookies fue retirada."
    >
      <div className="space-y-4">
        <div
          className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border ${
            conn?.status === 'connected'
              ? 'bg-emerald-500/8 border-emerald-500/20'
              : 'bg-zinc-800/40 border-zinc-700/50'
          }`}
        >
          <div className="text-sm min-w-0">
            <p className="font-medium text-zinc-200">
              Estado: <span className="text-zinc-400">{statusLabel}</span>
            </p>
            {conn?.status === 'connected' && (
              <p className="text-xs text-zinc-500 mt-0.5 truncate">
                @{conn.username}
                {conn.name ? ` · ${conn.name}` : ''}
                {conn.lastSync
                  ? ` · última sync ${new Date(conn.lastSync).toLocaleString('es')}`
                  : ''}
              </p>
            )}
          </div>
          {conn?.status === 'connected' ? (
            <button
              type="button"
              onClick={() => void handleDisconnect()}
              disabled={busy}
              className="apple-btn apple-btn-secondary text-xs shrink-0"
            >
              Desconectar
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleConnect()}
              disabled={busy || !(savedId || conn?.hasClientId)}
              className="apple-btn apple-btn-primary text-xs shrink-0 disabled:opacity-40"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : null}
              Conectar X
            </button>
          )}
        </div>

        {savedId ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-500/8 border border-emerald-500/20">
              <div className="flex items-center gap-2.5">
                <Check size={15} className="text-emerald-400 shrink-0" />
                <div className="text-sm">
                  <span className="text-emerald-300">Client ID: </span>
                  <span className="text-zinc-400 font-mono text-xs">{savedId}</span>
                  {savedSecret && (
                    <>
                      <span className="text-zinc-600 mx-2">·</span>
                      <span className="text-emerald-300">Secreto: </span>
                      <span className="text-zinc-400 font-mono text-xs">{savedSecret}</span>
                    </>
                  )}
                </div>
              </div>
              <button
                onClick={handleRemove}
                className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                title="Eliminar credenciales X OAuth"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-2">
              <input
                type="text"
                placeholder="Client ID (ID de cliente)"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-[12px] glass-thin text-zinc-200 text-sm placeholder:text-[var(--apple-label-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--apple-blue)]/35 focus:border-transparent/50 font-mono"
              />
              <input
                type="password"
                placeholder="Client Secret (opcional para clientes públicos)"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                className="w-full px-3 py-2.5 rounded-[12px] glass-thin text-zinc-200 text-sm placeholder:text-[var(--apple-label-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--apple-blue)]/35 focus:border-transparent/50 font-mono"
              />
            </div>
            <button
              onClick={handleSave}
              disabled={saving || !clientId.trim()}
              className="apple-btn apple-btn-primary w-full disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Key size={14} />}
              {saving ? 'Guardando...' : 'Guardar credenciales X OAuth'}
            </button>
          </div>
        )}

        {conn?.costEstimate7d && (
          <p className="text-xs text-zinc-500 leading-relaxed">
            Solicitudes orientativas: 7 días ~{conn.costEstimate7d.estimatedRequests}; 60 días ~
            {conn.costEstimate60d?.estimatedRequests ?? '—'}. Owned Read: US$
            {conn.costEstimate7d.ownedReadUsdPerResource.toFixed(3)} por recurso devuelto.
            {' '}{conn.costEstimate7d.disclaimer}{' '}
            <a href={conn.costEstimate7d.docsUrl} target="_blank" rel="noopener noreferrer" className="text-[var(--apple-blue)] underline underline-offset-2">
              Docs API X
            </a>
          </p>
        )}

        <div className="text-xs text-zinc-600 space-y-1">
          <p>
            Scopes: <code className="font-mono">bookmark.read tweet.read users.read offline.access</code>
          </p>
          <p>
            Obtén credenciales en el{' '}
            <a href="https://developer.x.com/en/portal/dashboard" target="_blank" rel="noopener noreferrer" className="text-[var(--apple-blue)] underline underline-offset-2">
              Portal de Desarrolladores de X
            </a>
          </p>
          <p>
            URL de callback: <code className="bg-zinc-800 px-1.5 py-0.5 rounded font-mono text-zinc-400">{callbackUrl}</code>
          </p>
          <p className="text-amber-600/80">
            Las rutas de cookies auth_token/ct0 y GraphQL interno fueron retiradas (HTTP 410); los bookmarks ya importados se conservan.
          </p>
        </div>
      </div>
    </Section>
  )
}
export default function SettingsPage() {
  const [toast, setToast] = useState<Toast | null>(null)
  const mounted = typeof window !== 'undefined'
  const [vaultInfo, setVaultInfo] = useState<{ path: string | null; lastSync: string | null }>({
    path: null,
    lastSync: null,
  })

  const showToast = useCallback((t: Toast) => {
    setToast(t)
    setTimeout(() => setToast(null), 4000)
  }, [])

  useEffect(() => {
    fetch('/api/settings')
      .then((r) => r.json())
      .then((d: { vaultPath?: string; lastVaultSync?: string }) => {
        setVaultInfo({ path: d.vaultPath ?? null, lastSync: d.lastVaultSync ?? null })
      })
      .catch(() => {})
  }, [])

  const lastSyncLabel =
    mounted && vaultInfo.lastSync
      ? new Date(vaultInfo.lastSync).toLocaleString('es')
      : vaultInfo.lastSync
        ? vaultInfo.lastSync
        : 'Nunca — ve a Capturar → Sincronizar vault'

  return (
    <div className="midor-page max-w-2xl">
      <header className="midor-page-hero">
        <p className="midor-section-label">Midor Studio</p>
        <h1 className="midor-title">Configuración</h1>
        <p className="midor-subtitle">
          IA, vault y datos del índice local. El Second Brain (Markdown) sigue siendo la fuente de verdad.
        </p>
      </header>

      {toast && (
        <div className="mb-6">
          <ToastAlert toast={toast} />
        </div>
      )}

      <div className="space-y-4">
        <Section
          icon={Database}
          title="Vault (Second Brain)"
          description="Ruta del Obsidian vault que Midor indexa. Sincroniza desde Capturar."
        >
          <div className="space-y-2 text-sm">
            <div>
              <span className="text-zinc-500 text-xs">Ruta</span>
              <p className="font-mono text-xs text-zinc-300 break-all">
                {vaultInfo.path ?? 'No configurado — ve a Capturar → Sincronizar vault'}
              </p>
            </div>
            <div>
              <span className="text-zinc-500 text-xs">Última sincronización</span>
              <p className="text-zinc-300" suppressHydrationWarning>
                {lastSyncLabel}
              </p>
            </div>
            <a
              href="/import"
              className="inline-flex text-xs text-[var(--apple-blue)] hover:underline mt-1"
            >
              Ir a Capturar / Sync →
            </a>
          </div>
        </Section>

        <ApiKeySection onToast={showToast} />

        <XOAuthSection onToast={showToast} />

        <DataSection />

        <DangerZoneSection onToast={showToast} />

        <Section
          icon={RefreshCw}
          title="Actualizaciones de la app"
          description="Publicás un release en GitHub; Midor avisa y puede instalar sola"
        >
          <AppUpdater autoCheck />
        </Section>

        <Section icon={Info} title="Acerca de Midor Studio" description="Capa web del Second Brain">
          <p className="text-sm text-zinc-400 leading-relaxed">
            Midor Studio indexa tu vault Obsidian (raw + wiki), te deja preguntar con el proveedor de IA activo,
            explorar el grafo, armar rutas de aprendizaje y capturar URLs. No sustituye la
            ingesta del vault: la complementa.
          </p>
          <p className="text-xs text-zinc-600 mt-3">
            Vocabulario: <strong className="text-zinc-400">nodo</strong>,{' '}
            <strong className="text-zinc-400">fuente</strong>,{' '}
            <strong className="text-zinc-400">concepto</strong>,{' '}
            <strong className="text-zinc-400">dominio</strong> — no &quot;bookmarks&quot;.
          </p>
        </Section>
      </div>
    </div>
  )
}
