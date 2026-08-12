# language: es
@p0 @learning
Característica: Meta → ruta → edición → aprendizaje → quiz → persistencia
  Como estudiante de Midor
  Quiero crear una meta, construir y editar una ruta, practicar con evidencia
  Y recuperar el progreso tras un reinicio del proceso (misma DB temporal)

  Antecedentes:
    Dado un catálogo sintético de conceptos con prerrequisitos

  @p0
  Escenario: Flujo completo de aprendizaje con persistencia tras reinicio
    Dado una meta de aprendizaje "Dominar fundamentos IA local gherkin"
    Cuando construyo una ruta desde las semillas del catálogo
    Entonces la ruta queda lista con al menos 2 pasos
    Cuando edito la ruta moviendo el último paso si es seguro
    Y completo lección, quiz, reflexión y aplicación del primer paso
    Entonces existe evidencia de progreso en la inscripción
    Cuando simulo reinicio de proceso y leo el estado de reanudación
    Entonces el progreso y el paso de reanudación persisten en la base temporal
