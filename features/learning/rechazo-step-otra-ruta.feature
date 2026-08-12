# language: es
@p0 @learning @progress
Característica: Rechazo de step de otra ruta
  Como sistema de progreso
  Debo rechazar acciones de progreso cuyo stepId no pertenece al pathId activo
  Para evitar corrupción de evidencia entre rutas

  Antecedentes:
    Dado un catálogo sintético de conceptos con prerrequisitos

  @p0
  Escenario: No se acepta lesson_complete con step de ruta extranjera
    Dado una meta de aprendizaje "Ruta principal gherkin"
    Cuando construyo una ruta desde las semillas del catálogo
    Entonces la ruta queda lista con al menos 2 pasos
    Dado una segunda ruta independiente con al menos un paso
    Cuando intento registrar progreso de un paso de la otra ruta en mi ruta
    Entonces el sistema rechaza el paso que no pertenece a la ruta
