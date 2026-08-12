# Proveedores de IA en Midor 0.1.8

Midor usa **BYOK** (Bring Your Own Key): la clave API pertenece al usuario y el
consumo se factura en el proyecto o cuenta API de ese proveedor. Midor no cobra
un plan de IA propio.

## Autenticación y facturación

| Proveedor | Camino soportado por Midor | Qué paga el consumo |
|---|---|---|
| OpenAI | API key | La cuenta API de OpenAI asociada a la key |
| Anthropic / Claude | API key | La cuenta API de Anthropic asociada a la key |
| xAI / Grok | API key | El team de xAI asociado a la key |
| Google Gemini | API key de Google AI Studio | El proyecto y cuota asociados a la key |

Los planes personales de ChatGPT, Claude, Grok o Gemini y las sesiones de sus
aplicaciones/CLI no se convierten automáticamente en una credencial API para un
producto de terceros. Por eso la interfaz no llama “SSO” al ingreso de una key
ni promete cargar el consumo a una suscripción personal.

Los puentes locales `claude` y `codex` están desactivados por defecto. Se pueden
habilitar explícitamente con `MIDOR_ENABLE_EXPERIMENTAL_CLI=1`, pero sólo cubren
algunas tareas, ejecutan un proceso local y no sustituyen BYOK para el producto
completo. Midor nunca lee tokens OAuth desde el Keychain ni desde archivos de
credenciales de esas CLI.

## Cobertura funcional

Con API key y un modelo multimodal de la lista soportada, los cuatro proveedores
usan el mismo contrato para:

- Preguntar y buscar sobre nodos con citas.
- Clasificar, resumir y analizar imágenes.
- Construir rutas, prerrequisitos, tarjetas y currículos de aprendizaje.
- Generar el Semanario.
- Analizar el post, hilo visible y respuestas de valor de un link de X.

Los documentos `txt`, `md`, `pdf`, `docx`, `pptx` y `xlsx` se extraen localmente
a texto o Markdown antes de cruzar el límite del proveedor. Las imágenes se
envían como entrada multimodal. YouTube usa su transcripción; X usa contenido
obtenido por la API oficial. Esta normalización evita que la paridad dependa de
que cada API acepte directamente todos los formatos binarios.

## Gates humanos

Las pruebas automatizadas verifican contratos, formatos, cancelación y que no se
filtren claves. Antes de usar un proveedor real, el onboarding hace una consulta
mínima con la key elegida. Esa prueba confirma la credencial y el modelo, pero no
garantiza saldo futuro, cuotas ni disponibilidad del proveedor.
