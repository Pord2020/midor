# language: es
@p0 @weekly
Característica: Semanario concurrente, caída intermedia y archivo
  Como lector del Second Brain
  Quiero ediciones semanales idempotentes, recuperables tras fallos
  Y un archivo con estado de lectura

  Antecedentes:
    Dado nodos suficientes en el índice sintético para el semanario

  @p0
  Escenario: Generación concurrente reusa la misma edición ready
    Cuando dos generaciones concurrentes de la misma semana "2026-W33"
    Entonces ambas lecturas concurrentes apuntan a la misma edición lista
    Y la edición tiene artículos y está lista

  @p0
  Escenario: Caída intermedia generating y reintento
    Cuando simulo caída intermedia dejando una edición en estado generating
    Y reintento la generación determinista de esa semana
    Entonces obtengo una edición ready recuperada o nueva
    Y el markdown del semanario existe en el vault temporal si hay vaultPath

  @p0
  Escenario: Archivo y estado de lectura
    Cuando genero la edición semanal "2026-W32" de forma determinista
    Entonces la edición tiene artículos y está lista
    Cuando marco la edición como leída y guardo otra para después
    Entonces el archivo lista al menos 2 ediciones
