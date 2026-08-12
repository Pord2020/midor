# language: es
@p0 @mcp
Característica: MCP lectura segura — traversal, symlink y límites
  Como servidor MCP read-only
  Debo permitir lecturas bajo el vault sintético
  Y bloquear traversal, escapes y archivos excesivos

  Antecedentes:
    Dado un vault temporal con nota legible y un secreto fuera del vault

  @p0
  Escenario: Lectura relativa permitida
    Cuando leo por MCP la nota relativa wiki/nota-mcp.md
    Entonces la lectura MCP es exitosa y contiene el contenido sintético

  @p0
  Escenario: Path traversal denegado
    Cuando intento traversal MCP con "../secret-outside.txt"
    Entonces la lectura MCP es denegada

  @p0
  Escenario: Path absoluto denegado
    Cuando intento traversal MCP con "/etc/passwd"
    Entonces la lectura MCP es denegada

  @p0
  Escenario: Escape por symlink
    Cuando intento escape por symlink fuera del vault
    Entonces el symlink escape se deniega o se documenta gap P0 de realpath

  @p0
  Escenario: Límite de tamaño de archivo
    Cuando intento leer un archivo que excede el límite de tamaño MCP
    Entonces MCP rechaza por tamaño excesivo

  @p0
  Escenario: Tope de cuerpo en respuesta
    Cuando consulto límites de lectura del servidor MCP
    Entonces el contenido devuelto no supera el tope de cuerpo MCP
