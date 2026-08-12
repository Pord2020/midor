'use client'

import * as Dialog from '@radix-ui/react-dialog'
import { usePathname } from 'next/navigation'
import { HelpCircle, X } from 'lucide-react'

type HelpContent = { title: string; purpose: string; start: string; tip: string }

const HELP: Array<[prefix: string, content: HelpContent]> = [
  ['/ai-search', { title: 'Búsqueda con IA', purpose: 'Amplía una búsqueda sobre tu índice con ayuda del proveedor de IA activo.', start: 'Describe el tema y revisa los nodos recuperados.', tip: 'La respuesta sólo puede ser tan buena como el contenido ya indexado.' }],
  ['/categories', { title: 'Categorías', purpose: 'Agrupa y recorre nodos por los dominios detectados en tu vault.', start: 'Abre un dominio para revisar sus nodos.', tip: 'Las categorías se actualizan al sincronizar el vault.' }],
  ['/categorize', { title: 'Categorizar', purpose: 'Revisa nodos que todavía necesitan un dominio útil.', start: 'Confirma o corrige la categoría sugerida.', tip: 'Una categoría coherente mejora la exploración y las rutas.' }],
  ['/duplicates', { title: 'Duplicados', purpose: 'Detecta posibles copias del mismo contenido antes de que ensucien el índice.', start: 'Compara cada par antes de decidir.', tip: 'No elimines una nota sólo por un título parecido; revisa el contenido.' }],
  ['/mindmap', { title: 'Mapa mental', purpose: 'Presenta conexiones entre temas y fuentes en una vista espacial.', start: 'Selecciona un nodo para centrar sus relaciones.', tip: 'El mapa representa vínculos del índice; no inventa relaciones ausentes.' }],
  ['/queue', { title: 'Cola', purpose: 'Reúne lo que dejaste pendiente para leer o procesar.', start: 'Abre el primer elemento y decide su siguiente estado.', tip: 'Usa recordatorios sólo para elementos que requieren una fecha real.' }],
  ['/novedades', { title: 'Novedades', purpose: 'Explica en lenguaje simple qué cambió en esta versión de Midor.', start: 'Abre cada función desde su enlace para probarla.', tip: 'Las integraciones opcionales indican cuándo necesitan configuración externa.' }],
  ['/ask', { title: 'Preguntar', purpose: 'Responde usando los nodos de tu propio cerebro y muestra las fuentes que sustentan la respuesta.', start: 'Escribe una pregunta concreta sobre algo que ya capturaste.', tip: 'Revisa las fuentes citadas antes de usar la respuesta para decidir.' }],
  ['/learn', { title: 'Aprendizaje', purpose: 'Convierte tus fuentes en rutas, práctica y evidencia de avance.', start: 'Elige una meta o abre una ruta activa para continuar.', tip: 'Completar una lectura no equivale a dominarla: registra evidencia y responde el quiz.' }],
  ['/feed', { title: 'Feed de estudio', purpose: 'Te ayuda a revisar nodos pendientes en una secuencia enfocada.', start: 'Abre una tarjeta y decide si estudiarla, posponerla o marcarla como revisada.', tip: 'Sincroniza el vault si no aparece una captura reciente.' }],
  ['/paths', { title: 'Rutas', purpose: 'Organiza conceptos relacionados en un orden de aprendizaje.', start: 'Elige una fuente inicial y genera o abre su ruta.', tip: 'Cuando ya existe evidencia, Midor conserva el historial en una nueva versión.' }],
  ['/import', { title: 'Capturar', purpose: 'Añade documentos y enlaces a tu vault y luego los incorpora al índice local.', start: 'Carga un documento o pega una URL; después sincroniza el vault.', tip: 'Los links de X requieren confirmación porque pueden generar cobros externos.' }],
  ['/digest', { title: 'Semanario', purpose: 'Reúne tus ideas recientes en una edición personal que puedes releer.', start: 'Genera la edición de esta semana o abre una del archivo.', tip: 'La generación consume el proveedor de IA que configuraste.' }],
  ['/settings', { title: 'Configuración', purpose: 'Controla el proveedor de IA, X, el vault y los datos locales de Midor.', start: 'Prueba cada credencial después de guardarla.', tip: 'Las API keys se guardan localmente; nunca las pegues en capturas o soporte.' }],
  ['/bookmarks', { title: 'Explorar nodos', purpose: 'Busca y filtra todo lo que ya forma parte de tu cerebro.', start: 'Busca por concepto, título o contenido.', tip: 'Abre la ficha de un nodo para ver su contenido y conexiones.' }],
  ['/nodes', { title: 'Detalle del nodo', purpose: 'Muestra el contenido, origen y conexiones de una fuente o concepto de tu cerebro.', start: 'Revisa el contenido y abre sus relaciones o la fuente original.', tip: 'Los datos provienen de tu índice local; sincroniza el vault si la nota cambió.' }],
  ['/collections', { title: 'Colecciones', purpose: 'Agrupa nodos que quieres consultar o compartir juntos.', start: 'Crea una colección y añade nodos relacionados.', tip: 'Una colección organiza; no modifica la fuente original del vault.' }],
  ['/graph', { title: 'Grafo', purpose: 'Muestra conexiones entre nodos y wikilinks de tu vault.', start: 'Selecciona un nodo para explorar sus vecinos.', tip: 'Sincroniza el vault cuando hayas creado enlaces nuevos en Obsidian.' }],
  ['/trending', { title: 'Tendencias', purpose: 'Resume qué temas aparecen con más fuerza en tu conocimiento reciente.', start: 'Revisa un tema y abre sus nodos asociados.', tip: 'Una tendencia refleja tu índice, no una medición del mundo exterior.' }],
  ['/', { title: 'Inicio', purpose: 'Resume el estado de tu cerebro y te lleva a las acciones más frecuentes.', start: 'Captura una fuente, haz una pregunta o continúa una ruta.', tip: 'Si faltan nodos recientes, sincroniza el vault desde Capturar.' }],
]

export function helpForPath(pathname: string): HelpContent | null {
  return HELP.find(([prefix]) => prefix === '/' ? pathname === '/' : pathname.startsWith(prefix))?.[1] ?? null
}

export default function ContextualHelp() {
  const pathname = usePathname()
  if (pathname === '/onboarding') return null
  const content = helpForPath(pathname)
  if (!content) return null

  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button type="button" className="fixed right-4 bottom-4 z-30 w-11 h-11 rounded-full glass-strong shadow-lg flex items-center justify-center text-[var(--apple-blue)] hover:scale-105 transition-transform" aria-label={`Ayuda sobre ${content.title}`}>
          <HelpCircle size={21} strokeWidth={1.8} aria-hidden />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm" />
        <Dialog.Content className="fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(92vw,480px)] max-h-[85dvh] overflow-y-auto glass-card p-6 shadow-2xl focus:outline-none" aria-describedby="context-help-description">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="midor-section-label text-[var(--apple-blue)]">Ayuda en esta sección</p>
              <Dialog.Title className="text-2xl font-semibold tracking-[-0.02em] mt-1">{content.title}</Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button type="button" className="w-11 h-11 -mr-2 -mt-2 rounded-full flex items-center justify-center text-[var(--apple-label-secondary)] hover:bg-[var(--apple-fill)]" aria-label="Cerrar ayuda">
                <X size={18} aria-hidden />
              </button>
            </Dialog.Close>
          </div>
          <p id="context-help-description" className="midor-body mt-4">{content.purpose}</p>
          <div className="mt-5 space-y-3 text-sm">
            <div className="rounded-xl bg-[var(--apple-fill)] p-4"><strong>Para empezar:</strong> {content.start}</div>
            <div className="rounded-xl border border-[var(--apple-separator)] p-4"><strong>Ten en cuenta:</strong> {content.tip}</div>
          </div>
          <Dialog.Close asChild>
            <button type="button" className="apple-btn apple-btn-primary w-full mt-5">Entendido</button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
