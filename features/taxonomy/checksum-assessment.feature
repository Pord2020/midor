# language: es
@p0 @taxonomy
Característica: Taxonomía OS — checksum y assessment no-prereq
  Como motor de rutas
  Debo verificar checksums del dataset de currículum
  Y nunca tratar assessment (SIMCE/PAES) como prerrequisito de orden

  Antecedentes:
    Dado el fixture de taxonomía OS en tests/fixtures/os-taxonomy

  @p0
  Escenario: Checksum del manifiesto y política assessment_never_prereq
    Cuando cargo el manifiesto y verifico checksums
    Entonces la taxonomía está disponible con política assessment_never_prereq
    Cuando listo hilos sembrables de taxonomía
    Entonces todos los hilos sembrables tienen canSeedPath verdadero
    Y ningún hint de orden usa assessment como prerrequisito
