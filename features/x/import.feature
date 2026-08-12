# language: es
@p0 @import @x
Característica: Import X reanudable, idempotente y cancelable
  Como operador de sincronización
  Quiero importar bookmarks con fixtures sintéticos
  Sin red real ni tokens de producción

  @p0
  Escenario: Import manual e idempotencia
    Dado un job de import X manual pendiente
    Cuando importo el fixture de bookmarks X página 1
    Entonces el job de import termina en estado "done"
    Y se crean al menos 2 bookmarks en el primer import
    Cuando reimporto el mismo fixture de bookmarks X página 1
    Entonces el job de import termina en estado "done"
    Y el reimport es idempotente con duplicados y sin nuevas creaciones netas

  @p0
  Escenario: Import oficial multipágina con fetch mock
    Cuando importo vía API oficial con fetch sintético multipágina
    Entonces el import oficial multipágina termina done con hallazgos

  @p0
  Escenario: Cancelación de job en curso
    Cuando inicio import oficial y solicito cancelación al primer page
    Entonces el job queda cancelado o done según política de cancelación

  @p0
  Escenario: Reanudación desde cursor
    Cuando reanudo un job con cursor sintético ya avanzado
    Entonces el job reanudado termina en done
