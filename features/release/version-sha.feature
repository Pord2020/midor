# language: es
@p0 @release
Característica: Versión y SHA coherentes en artefactos
  Como pipeline de release
  Debo poder leer versión de package.json y SHA git
  Y alinear User-Agent / artefactos en major.minor

  @p0
  Escenario: package.json semver y SHA de 40 hex
    Cuando leo la versión de package.json
    Entonces la versión es un semver no vacío
    Cuando obtengo el SHA git del repositorio
    Entonces el SHA es un hash de 40 caracteres hex
    Y package.json y el User-Agent de bookmarks-api son coherentes en major.minor
