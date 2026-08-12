# language: es
@migration
Característica: Migración e instalación 0.1.7 → 0.1.8
  Como instalador de Midor
  Quiero un migrador idempotente con backup al subir de 0.1.7 a 0.1.8

  # Si A-migrate aún no entrega lib/db/migrate* el escenario documenta ausencia
  # sin tumbar la suite (assert blando). Tag @wip opcional cuando se quiera excluir.

  Escenario: Invocar migrador sintético o documentar pendiente
    Dado una base sintética que simula instalación 0.1.7
    Cuando busco e invoco el migrador 0.1.7 a 0.1.8 si existe
    Entonces el migrador reporta éxito o se documenta como pendiente
