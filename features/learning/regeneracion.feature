# language: es
@p0 @learning
Característica: Regeneración de ruta y preservación histórica
  Como estudiante
  Quiero regenerar una ruta tras acumular evidencia
  Sin perder el historial de la versión anterior

  Antecedentes:
    Dado un catálogo sintético de conceptos con prerrequisitos

  @p0
  Escenario: Regenerar crea versión nueva y preserva progreso anterior
    Dado una meta de aprendizaje "Ruta regenerable gherkin"
    Cuando construyo una ruta desde las semillas del catálogo
    Y completo lección, quiz, reflexión y aplicación del primer paso
    Entonces existe evidencia de progreso en la inscripción
    Y no puedo editar la ruta con evidencia sin regenerar
    Cuando regenero la ruta
    Entonces aparece una versión nueva y la anterior queda superada
    Y el progreso histórico de la versión anterior se preserva
