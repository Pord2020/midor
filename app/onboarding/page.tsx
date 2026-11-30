'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Brain, Check, ExternalLink, FileText, Loader2, Sparkles } from 'lucide-react'

type Provider = 'openai' | 'anthropic' | 'xai' | 'gemini'
type Status = {
  completed: boolean
  legacy: boolean
  name: string | null
  vaultPath: string
  provider: Provider | null
  providerManagedByEnvironment: boolean
  milestones: { name: boolean; provider: boolean; vault: boolean; source: boolean; question: boolean }
}

const PROVIDERS: Array<{ id: Provider; name: string; placeholder: string }> = [
  { id: 'openai', name: 'OpenAI', placeholder: 'sk-…' },
  { id: 'anthropic', name: 'Claude', placeholder: 'sk-ant-…' },
  { id: 'xai', name: 'Grok', placeholder: 'xai-…' },
  { id: 'gemini', name: 'Gemini', placeholder: 'API key de Google AI Studio' },
]

async function jsonPost(url: string, body: unknown) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok || data.error) throw new Error(String(data.error ?? 'No se pudo completar la acción.'))
  return data
}

export default function OnboardingPage() {
  const router = useRouter()
  const fileRef = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<Status | null>(null)
  const [name, setName] = useState('')
  const [provider, setProvider] = useState<Provider>('openai')
  const [apiKey, setApiKey] = useState('')
  const [vaultPath, setVaultPath] = useState('')
  const [question, setQuestion] = useState('¿Cuál es la idea principal de esta fuente y cómo puedo aplicarla?')
  const [answer, setAnswer] = useState('')
  const [source, setSource] = useState<{ id: string; title: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    const response = await fetch('/api/onboarding/status', { cache: 'no-store' })
    const next = await response.json() as Status
    setStatus(next)
    setName(next.name ?? '')
    setVaultPath(next.vaultPath)
    if (next.provider) setProvider(next.provider)
  }

  useEffect(() => { void load() }, [])

  async function run(label: string, task: () => Promise<void>) {
    setBusy(label); setError(null)
    try { await task(); await load() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(null) }
  }

  if (!status) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="animate-spin" aria-label="Cargando configuración" /></div>

  const steps = [status.milestones.name, status.milestones.provider, status.milestones.vault, status.milestones.source, status.milestones.question]
  const allDone = steps.every(Boolean)
  const current = steps.findIndex((done) => !done)

  return (
    <main className="min-h-screen w-full px-4 py-6 sm:py-10">
      <div className="max-w-2xl mx-auto">
        <header className="text-center mb-6">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-gradient-to-br from-[#0a84ff] to-[#5e5ce6] flex items-center justify-center shadow-lg"><Sparkles size={20} className="text-white" aria-hidden /></div>
          <p className="midor-section-label mt-4 text-[var(--apple-blue)]">Configuración inicial</p>
          <h1 className="midor-title mt-1">{status.name ? `Hola, ${status.name}` : 'Hagamos que Midor sea tuyo'}</h1>
          <p className="midor-subtitle mt-2 mx-auto">Cinco comprobaciones reales para que puedas capturar una fuente y preguntarle desde el primer día.</p>
        </header>

        {status.completed ? (
          <section className="glass-card p-6 text-center">
            <h2 className="text-xl font-semibold">{status.legacy ? 'Tu Midor ya tiene contenido' : 'Tu configuración inicial está completa'}</h2>
            <p className="midor-body mt-2">{status.legacy ? 'Reconocimos esta instalación existente, así que no bloquearemos tu actualización.' : 'Ya verificaste proveedor, vault, fuente y una primera pregunta.'}</p>
            <button className="apple-btn apple-btn-primary mt-5" onClick={() => router.replace('/novedades')}>Ver novedades de 0.1.9</button>
          </section>
        ) : (
          <>
            <ol className="flex items-center justify-center gap-2 mb-5" aria-label="Progreso de configuración">
              {steps.map((done, index) => <li key={index} className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-semibold ${done ? 'bg-[var(--apple-green)] text-black' : index === current ? 'bg-[var(--apple-blue)] text-black' : 'bg-[var(--apple-fill)] text-[var(--apple-label-secondary)]'}`} aria-current={index === current ? 'step' : undefined}>{done ? <Check size={15} aria-label="Completado" /> : index + 1}</li>)}
            </ol>

            <section className="glass-card p-5 sm:p-7">
              {!allDone && current === 0 && <div><h2 className="text-xl font-semibold">¿Cómo quieres que te llamemos?</h2><p className="midor-body mt-1">Usaremos este nombre para recibirte dentro de Midor.</p><label className="block mt-5 text-sm font-medium" htmlFor="onboarding-name">Tu nombre</label><input id="onboarding-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} className="w-full mt-2 px-4 py-3 bg-[var(--apple-fill)] border border-[var(--apple-separator)]" autoComplete="name" /><button className="apple-btn apple-btn-primary w-full mt-5" disabled={busy !== null} onClick={() => run('profile', async () => { await jsonPost('/api/onboarding', { action: 'profile', name }) })}>Guardar mi nombre</button></div>}

              {current === 1 && <div><h2 className="text-xl font-semibold">Elige quién hará las tareas de IA</h2><p className="midor-body mt-1">Usaremos tu propia API key. No es SSO ni usa tu plan personal: el consumo se carga a la cuenta API asociada a esa key.</p><fieldset className="grid grid-cols-2 gap-2 mt-5"><legend className="sr-only">Proveedor de IA</legend>{PROVIDERS.map((item) => <label key={item.id} className={`rounded-xl border p-3 cursor-pointer ${provider === item.id ? 'border-[var(--apple-blue)] bg-[var(--apple-blue-soft)]' : 'border-[var(--apple-separator)]'}`}><input type="radio" className="sr-only" name="provider" value={item.id} checked={provider === item.id} onChange={() => { setProvider(item.id); setApiKey('') }} /><span className="font-semibold">{item.name}</span></label>)}</fieldset><label className="block mt-4 text-sm font-medium" htmlFor="onboarding-key">API key de {PROVIDERS.find((item) => item.id === provider)?.name}</label><input id="onboarding-key" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={PROVIDERS.find((item) => item.id === provider)?.placeholder} className="w-full mt-2 px-4 py-3 bg-[var(--apple-fill)] border border-[var(--apple-separator)]" autoComplete="off" /><button className="apple-btn apple-btn-primary w-full mt-5" disabled={busy !== null || !apiKey.trim() || status.providerManagedByEnvironment} onClick={() => run('provider', async () => { await jsonPost('/api/onboarding', { action: 'provider', provider, apiKey }); setApiKey('') })}>{busy === 'provider' ? 'Probando conexión real…' : 'Probar y guardar proveedor'}</button>{status.providerManagedByEnvironment && <p className="mt-3 text-sm text-[var(--apple-orange)]" role="alert">Esta instalación administra IA por variables MIDOR_LLM_*; quítalas para configurar BYOK aquí.</p>}</div>}

              {current === 2 && <div><h2 className="text-xl font-semibold">Conecta tu vault de Obsidian</h2><p className="midor-body mt-1">Elige la carpeta que Obsidian usa como vault. Midor comprobará que existe, que puede escribir y que Obsidian ya la abrió.</p><a href="https://obsidian.md/download" target="_blank" rel="noopener noreferrer" className="apple-btn apple-btn-secondary mt-4">Descargar Obsidian <ExternalLink size={14} aria-hidden /></a><label className="block mt-5 text-sm font-medium" htmlFor="onboarding-vault">Ruta completa del vault</label><input id="onboarding-vault" value={vaultPath} onChange={(e) => setVaultPath(e.target.value)} className="w-full mt-2 px-4 py-3 bg-[var(--apple-fill)] border border-[var(--apple-separator)] font-mono text-sm" /><p className="text-xs text-[var(--apple-label-tertiary)] mt-2">Si es un vault nuevo, ábrelo primero en Obsidian para crear su configuración.</p><button className="apple-btn apple-btn-primary w-full mt-5" disabled={busy !== null} onClick={() => run('vault', async () => { await jsonPost('/api/onboarding', { action: 'vault', path: vaultPath }) })}>{busy === 'vault' ? 'Comprobando carpeta…' : 'Verificar y conectar vault'}</button></div>}

              {current === 3 && <div><h2 className="text-xl font-semibold">Añade tu primera fuente</h2><p className="midor-body mt-1">Elige un TXT, Markdown, PDF, Word, PowerPoint o Excel con algo que quieras recordar. Lo convertiremos, guardaremos en el vault y comprobaremos en el índice.</p><label htmlFor="onboarding-source" className="sr-only">Documento para añadir como primera fuente</label><input id="onboarding-source" ref={fileRef} type="file" accept=".txt,.md,.pdf,.docx,.pptx,.xlsx,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; if (!file) return; void run('source', async () => { const form = new FormData(); form.append('file', file); const upload = await fetch('/api/ingest/file', { method: 'POST', body: form }); const data = await upload.json() as { error?: string; bookmarkId?: string }; if (!upload.ok || !data.bookmarkId) throw new Error(data.error ?? 'No se pudo guardar el archivo.'); const sync = await fetch('/api/sync/vault', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vaultPath }) }); if (!sync.ok) { const detail = await sync.json() as { error?: string }; throw new Error(detail.error ?? 'No se pudo sincronizar.'); } const verified = await jsonPost('/api/onboarding', { action: 'source', bookmarkId: data.bookmarkId }); setSource(verified.bookmark as { id: string; title: string }) }) }} /><button type="button" className="w-full mt-5 min-h-32 rounded-2xl border border-dashed border-[var(--apple-blue)]/60 bg-[var(--apple-blue-soft)] flex flex-col items-center justify-center gap-2" disabled={busy !== null} onClick={() => fileRef.current?.click()}><FileText size={28} className="text-[var(--apple-blue)]" aria-hidden /><span className="font-semibold">{busy === 'source' ? 'Guardando, sincronizando y verificando…' : 'Elegir documento'}</span></button>{source && <p className="mt-3 text-sm text-[var(--apple-green)]" role="status">Fuente verificada: {source.title}</p>}</div>}

              {current === 4 && <div><h2 className="text-xl font-semibold">Haz una pregunta a tu fuente</h2><p className="midor-body mt-1">No daremos este paso por listo hasta recibir una respuesta que cite la fuente que acabas de añadir.</p><label className="block mt-5 text-sm font-medium" htmlFor="onboarding-question">Tu pregunta</label><textarea id="onboarding-question" value={question} onChange={(e) => setQuestion(e.target.value)} rows={3} className="w-full mt-2 px-4 py-3 bg-[var(--apple-fill)] border border-[var(--apple-separator)] resize-y" /><button className="apple-btn apple-btn-primary w-full mt-4" disabled={busy !== null} onClick={() => run('question', async () => { const result = await jsonPost('/api/onboarding', { action: 'question', question }); setAnswer(String(result.answer ?? '')) })}>{busy === 'question' ? 'Consultando tu cerebro…' : 'Preguntar y verificar respuesta'}</button>{answer && <div className="mt-4 rounded-xl bg-[var(--apple-fill)] p-4" role="status"><div className="flex gap-2 font-semibold"><Brain size={17} aria-hidden />Respuesta verificada</div><p className="text-sm leading-6 mt-2 whitespace-pre-wrap">{answer}</p></div>}</div>}

              {allDone && <div className="text-center"><Brain size={42} className="mx-auto text-[var(--apple-green)]" aria-hidden /><h2 className="text-2xl font-semibold mt-3">Tu cerebro está listo</h2><p className="midor-body mt-2">Ya comprobamos proveedor, vault, fuente y una respuesta basada en ella.</p><button className="apple-btn apple-btn-primary w-full mt-5" disabled={busy !== null} onClick={() => run('complete', async () => { await jsonPost('/api/onboarding', { action: 'complete' }); router.replace('/') })}>Entrar a Midor</button></div>}
            </section>

            {error && <div className="mt-4 rounded-xl border border-[var(--apple-red)]/40 bg-[var(--apple-red)]/10 p-4 text-sm text-[var(--apple-red)]" role="alert">{error}</div>}
            <p className="text-center text-xs text-[var(--apple-label-tertiary)] mt-4">Puedes cerrar Midor y continuar después. Guardamos cada paso verificado.</p>
          </>
        )}
      </div>
    </main>
  )
}
