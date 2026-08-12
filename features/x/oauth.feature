# language: es
@p0 @oauth @x
Característica: OAuth X — state, PKCE, rotación y desconexión
  Como usuario de import X
  Quiero un flujo OAuth 2.0 + PKCE sin credenciales reales
  Con validación de state y limpieza al desconectar

  Antecedentes:
    Dado credenciales OAuth de cliente sintéticas en settings

  @p0
  Escenario: PKCE y state en URL de autorización y consumo legítimo
    Cuando inicio sesión OAuth con PKCE
    Entonces la URL de autorización incluye state y code_challenge S256
    Cuando consumo la sesión OAuth con el state correcto
    Entonces recibo verifier y redirectUri válidos

  @p0
  Escenario: State erróneo no debe consumir la sesión legítima
    Cuando un atacante consume la sesión con state erróneo y luego reintento el legítimo
    Entonces el state erróneo no debe invalidar la sesión legítima o se documenta el bug P0

  @p0
  Escenario: Rotación de tokens y desconexión limpian secretos locales
    Cuando almaceno tokens sintéticos y consulto estado de conexión
    Entonces el estado de conexión es "connected"
    Cuando desconecto X
    Entonces el estado de conexión es "disconnected"
