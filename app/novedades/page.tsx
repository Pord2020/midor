import Link from 'next/link'
import {
  ArrowRight,
  BookOpenCheck,
  GraduationCap,
  Newspaper,
  RefreshCcw,
  ShieldCheck,
  Sparkles,
  UserRoundCheck,
} from 'lucide-react'

const novedades = [
  {
    title: 'Tus límites, tus credenciales, tus respaldos',
    description:
      'Midor separa las claves de IA de la base que respaldas, pone topes diarios al consumo externo y crea copias verificadas de la base local cada día.',
    detail:
      'Si alcanzas un límite, Midor se detiene con un aviso claro. Puedes cambiar los topes y restaurar un respaldo con el procedimiento documentado.',
    href: '/settings',
    action: 'Revisar seguridad y proveedor',
    icon: ShieldCheck,
    color: 'var(--apple-green)',
  },
  {
    title: 'Empieza con todo conectado',
    description:
      'La primera instalación te guía para elegir tu nombre y proveedor, conectar un vault real de Obsidian, añadir tu primera fuente y hacer una pregunta basada en ella.',
    detail:
      'Cada sección incluye un botón de ayuda “?” con su propósito, un primer paso y una recomendación práctica.',
    href: '/settings',
    action: 'Revisar mi configuración',
    icon: UserRoundCheck,
    color: 'var(--apple-blue)',
  },
  {
    title: 'Elige quién hace el trabajo de IA',
    description:
      'Configura tu propia clave de OpenAI, Claude, Grok o Gemini. Midor usa ese proveedor para preguntar, clasificar, resumir, crear rutas, preparar repasos y generar el Semanario.',
    detail:
      'La clave API se factura en la cuenta del proveedor. Iniciar sesión en su app o plan personal no transfiere automáticamente ese plan a Midor.',
    href: '/settings',
    action: 'Elegir proveedor de IA',
    icon: Sparkles,
    color: 'var(--apple-purple)',
  },
  {
    title: 'Aprende con un camino claro',
    description:
      'Convierte tus fuentes guardadas en rutas de aprendizaje. Midor organiza lecciones, registra evidencia de lo que entendiste y prepara repasos para ayudarte a avanzar.',
    detail: 'Incluye plan diario, progreso por ruta y repaso espaciado.',
    href: '/learn',
    action: 'Ir a Aprendizaje',
    icon: GraduationCap,
    color: 'var(--apple-green)',
  },
  {
    title: 'Tu conocimiento, en una edición semanal',
    description:
      'El Semanario reúne ideas de tus nodos en una lectura ordenada. Puedes volver a ediciones anteriores y guardar una edición para leerla después.',
    detail: 'La generación usa el proveedor de IA que tengas configurado.',
    href: '/digest',
    action: 'Abrir el Semanario',
    icon: Newspaper,
    color: 'var(--apple-orange)',
  },
  {
    title: 'Importa tus guardados de X con control',
    description:
      'Puedes conectar X mediante su autorización oficial o importar un archivo JSON. Al capturar un post, Midor intenta detectar su hilo y respuestas que aportan valor.',
    detail:
      'Conectar X requiere una app de desarrollador propia. La conversación visible se limita a la ventana reciente y al acceso contratado; disponibilidad y cobros dependen de X.',
    href: '/import',
    action: 'Ver opciones de captura',
    icon: RefreshCcw,
    color: 'var(--apple-blue)',
  },
  {
    title: 'Consulta Midor desde asistentes compatibles',
    description:
      'La conexión MCP permite buscar y leer tu conocimiento desde clientes compatibles, sin entregarles funciones para modificarlo.',
    detail: 'Es una opción avanzada que debes configurar de forma explícita en cada cliente.',
    href: '/settings',
    action: 'Revisar Configuración',
    icon: BookOpenCheck,
    color: 'var(--apple-purple)',
  },
] as const

export default function NovedadesPage() {
  return (
    <div className="min-h-screen">
      <div className="midor-page max-w-4xl">
        <header className="midor-page-hero">
          <p className="midor-section-label" style={{ color: 'var(--apple-blue)' }}>
            <Sparkles size={14} strokeWidth={1.75} aria-hidden />
            Versión 0.1.9
          </p>
          <h1 className="midor-title">Novedades de Midor</h1>
          <p className="midor-subtitle">
            Más formas de convertir lo que guardas en conocimiento que puedes aprender, revisar y
            volver a usar.
          </p>
        </header>

        <section aria-labelledby="whats-new-heading">
          <h2 id="whats-new-heading" className="sr-only">
            Funciones nuevas
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {novedades.map((item) => {
              const Icon = item.icon
              return (
                <article key={item.title} className="glass-card p-5 sm:p-6 flex flex-col">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center mb-4"
                    style={{
                      color: item.color,
                      background: `color-mix(in srgb, ${item.color} 14%, transparent)`,
                    }}
                    aria-hidden
                  >
                    <Icon size={20} strokeWidth={1.75} />
                  </div>
                  <h3 className="text-lg font-semibold tracking-[-0.015em] text-[var(--apple-label)]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-[var(--apple-label-secondary)]">
                    {item.description}
                  </p>
                  <p className="mt-3 text-xs leading-5 text-[var(--apple-label-tertiary)]">
                    {item.detail}
                  </p>
                  <Link
                    href={item.href}
                    className="mt-5 pt-1 inline-flex items-center gap-1.5 self-start text-sm font-semibold text-[var(--apple-blue)] hover:underline underline-offset-4"
                  >
                    {item.action}
                    <ArrowRight size={14} aria-hidden />
                  </Link>
                </article>
              )
            })}
          </div>
        </section>

        <aside className="mt-5 glass-card p-5 sm:p-6" aria-labelledby="safe-update-heading">
          <div className="flex gap-3">
            <ShieldCheck
              className="shrink-0 mt-0.5 text-[var(--apple-green)]"
              size={22}
              strokeWidth={1.75}
              aria-hidden
            />
            <div>
              <h2
                id="safe-update-heading"
                className="font-semibold text-[var(--apple-label)] tracking-[-0.01em]"
              >
                Una actualización que cuida tus datos
              </h2>
              <p className="mt-1 text-sm leading-6 text-[var(--apple-label-secondary)]">
                Midor crea respaldos locales verificados, conserva las últimas 14 copias y mantiene
                las credenciales fuera de la base. Tu contenido sigue en tu equipo y en tu vault.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
