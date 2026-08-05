# Captura de documentos (PDF → Markdown)

## Qué hace Midor

En **Capturar → Documentos**, los archivos se convierten a **Markdown** y se guardan en:

`{vault}/raw/documents/YYYY-MM-DD-titulo.md`

Así el vault (y Ask / Grok) trabajan sobre texto limpio en lugar del PDF binario → **menos tokens**.

## Orden de conversión

1. **MarkItDown** (Microsoft) — si está instalado  
   https://github.com/microsoft/markitdown  
2. Fallback nativo:
   - PDF → `pdf-parse` v2 (`PDFParse`)
   - DOCX → mammoth
   - XLSX → parser OOXML acotado; PPTX → parser XML propio

## Instalar MarkItDown (recomendado)

En la máquina de desarrollo / desktop:

```bash
cd studio
python3 -m venv .venv-markitdown
.venv-markitdown/bin/pip install 'markitdown[all]'
# o solo lo esencial: pip install markitdown
```

Midor busca, en este orden:

- `studio/.venv-markitdown/bin/markitdown`
- `markitdown` en el PATH
- `python -m` con import `markitdown`

## Desktop (.app)

El bundle incluye `pdf-parse` / mammoth / JSZip como fallback.  
MarkItDown es **opcional** (Python en el host). Si no está, el PDF igual se procesa con pdf-parse.

Para la polola: si quiere mejor calidad de PDF→MD, puede instalar MarkItDown en su Mac (misma receta) o vos lo incluís en el entorno del dev server.
