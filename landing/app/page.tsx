const release = "https://github.com/Pord2020/midor/releases/tag/v0.1.8";
const appleSilicon =
  "https://github.com/Pord2020/midor/releases/download/v0.1.8/Midor_0.1.8_aarch64.dmg";
const intel =
  "https://github.com/Pord2020/midor/releases/download/v0.1.8/Midor_0.1.8_x86_64.dmg";

const captureFormats = [
  "Obsidian",
  "PDF",
  "DOCX",
  "PPTX",
  "XLSX",
  "YouTube",
  "X",
  "Web",
];

export default function Home() {
  return (
    <main>
      <header className="site-nav" aria-label="Navegación principal">
        <a className="brand" href="#inicio" aria-label="Midor, volver al inicio">
          <img src="/midor-icon.png" width="34" height="34" alt="" />
          <span>Midor</span>
        </a>
        <nav aria-label="Secciones">
          <a href="#para-que-sirve">Qué hace</a>
          <a href="#privacidad">Privacidad</a>
          <a className="nav-download" href="#descargar">
            Descargar
          </a>
        </nav>
      </header>

      <section className="hero" id="inicio">
        <div className="hero-copy reveal">
          <p className="version">Midor para Mac · v0.1.8</p>
          <h1>Todo lo que guardas, vuelve a ser útil.</h1>
          <p className="hero-lede">
            Midor convierte tu archivo de Obsidian, documentos y enlaces en un sistema que
            puedes preguntar, estudiar y recorrer.
          </p>
          <div className="hero-actions">
            <a className="button button-primary" href={appleSilicon}>
              Descargar para Apple Silicon
            </a>
            <a className="text-link" href={intel}>
              ¿Tienes un Mac Intel?
            </a>
          </div>
          <p className="requirements">macOS 11 o posterior · descarga gratuita</p>
        </div>

        <div className="hero-product reveal" aria-label="Midor en macOS">
          <div className="window-shell">
            <div className="window-bar" aria-hidden="true">
              <span />
              <span />
              <span />
              <b>Midor</b>
            </div>
            <img
              src="/product/home.png"
              width="1440"
              height="960"
              alt="Pantalla de inicio de Midor con fuentes indexadas y accesos a Preguntar, Aprendizaje y Capturar"
            />
          </div>
        </div>
      </section>

      <section className="capture" id="para-que-sirve">
        <div className="section-copy reveal">
          <h2>Guardar no es recordar.</h2>
          <p>
            Midor mantiene el origen de cada idea y vuelve a ponerla delante de ti cuando
            preguntas, estudias o preparas tu semana.
          </p>
        </div>
        <div className="format-line" aria-label="Fuentes compatibles">
          {captureFormats.map((format) => (
            <span key={format}>{format}</span>
          ))}
        </div>
      </section>

      <section className="story">
        <article className="story-panel story-ask">
          <div className="story-copy reveal">
            <h2>Pregunta sobre lo que ya leíste.</h2>
            <p>
              Las respuestas citan las fuentes de tu archivo. Puedes abrirlas, comprobarlas y
              seguir leyendo desde ahí.
            </p>
          </div>
          <div className="story-screen reveal">
            <img
              src="/product/ask.png"
              width="1440"
              height="960"
              alt="Pantalla Preguntar de Midor con preguntas sugeridas y campo de consulta"
            />
          </div>
        </article>

        <article className="story-panel story-learn">
          <div className="story-copy reveal">
            <h2>Estudia con tu propio archivo.</h2>
            <p>
              Crea rutas, repasa con repetición espaciada y registra evidencia. El plan se ajusta
              al tiempo que tienes hoy.
            </p>
          </div>
          <div className="story-screen reveal">
            <img
              src="/product/learn.png"
              width="1440"
              height="960"
              alt="Centro de Aprendizaje de Midor con repaso, tiempo planificado y rutas"
            />
          </div>
        </article>

        <article className="story-panel story-weekly">
          <div className="story-copy reveal">
            <h2>Vuelve a tus ideas cada semana.</h2>
            <p>
              El Semanario reúne conexiones, preguntas y fuentes recientes en una edición que
              puedes leer y archivar.
            </p>
          </div>
          <div className="story-screen reveal">
            <img
              src="/product/semanario.png"
              width="1440"
              height="960"
              alt="El Semanario de Midor con una edición personal construida desde el archivo"
            />
          </div>
        </article>
      </section>

      <section className="x-section">
        <div className="x-copy reveal">
          <p className="x-mark" aria-hidden="true">
            X
          </p>
          <h2>Pega un hilo. Conserva lo que vale.</h2>
          <p>
            Midor reconoce la conversación, revisa las respuestas visibles y guarda el post junto
            a los comentarios que agregan contexto. Antes de consultar X, muestra el límite y el
            costo estimado.
          </p>
        </div>
        <div className="thread-demo reveal" aria-label="Ejemplo de análisis de una conversación de X">
          <div className="thread-root">
            <span className="avatar">M</span>
            <div>
              <b>Idea original</b>
              <p>Una afirmación que merece contexto, no sólo un bookmark.</p>
            </div>
          </div>
          <div className="thread-line" />
          <div className="thread-reply">
            <span>Respuesta seleccionada</span>
            <p>Aporta una fuente y cambia la lectura del hilo.</p>
          </div>
          <div className="thread-reply thread-reply-muted">
            <span>18 respuestas omitidas</span>
            <p>No agregaban evidencia ni una idea nueva.</p>
          </div>
        </div>
      </section>

      <section className="privacy" id="privacidad">
        <div className="privacy-heading reveal">
          <h2>Tus notas siguen siendo tuyas.</h2>
          <p>
            El vault y el índice viven en tu Mac. Cuando usas IA, Midor envía al proveedor que
            elegiste sólo el contexto necesario para responder.
          </p>
        </div>
        <div className="privacy-grid reveal">
          <div>
            <strong>Local primero</strong>
            <p>Obsidian conserva los archivos. SQLite sólo acelera la búsqueda.</p>
          </div>
          <div>
            <strong>Tu proveedor</strong>
            <p>OpenAI, Claude, Grok o Gemini con tu propia API key.</p>
          </div>
          <div>
            <strong>Sin encierro</strong>
            <p>Tus notas continúan siendo Markdown legible fuera de Midor.</p>
          </div>
        </div>
      </section>

      <section className="download" id="descargar">
        <div className="download-copy reveal">
          <img src="/midor-icon.png" width="72" height="72" alt="" />
          <h2>Tu archivo ya tiene memoria. Dale una forma de pensar.</h2>
          <p>Midor 0.1.8 para macOS 11 o posterior.</p>
        </div>
        <div className="download-options reveal">
          <a href={appleSilicon} className="download-option">
            <span>Apple Silicon</span>
            <strong>Mac con M1 o posterior</strong>
            <small>Descargar DMG · 97 MB</small>
          </a>
          <a href={intel} className="download-option">
            <span>Intel</span>
            <strong>Mac con procesador Intel</strong>
            <small>Descargar DMG · 99 MB</small>
          </a>
        </div>
        <p className="gatekeeper-note">
          Primera apertura: clic derecho en Midor y selecciona <b>Abrir</b>. La notarización de
          Apple todavía está pendiente.
        </p>
      </section>

      <footer>
        <a className="brand" href="#inicio">
          <img src="/midor-icon.png" width="28" height="28" alt="" />
          <span>Midor</span>
        </a>
        <p>Un Second Brain que vuelve a trabajar contigo.</p>
        <div>
          <a href={release}>Notas de versión</a>
          <a href="https://github.com/Pord2020/midor">GitHub</a>
        </div>
      </footer>
    </main>
  );
}
