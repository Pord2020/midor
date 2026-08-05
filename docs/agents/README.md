# Agentes de Midor Studio

Copias del kit genérico `/Users/witi/Agentes -`, **sin reescribir** el rol, con bloque de
adaptación de stack Midor al inicio del cuerpo.

| Archivo | Rol |
|---------|-----|
| `product-owner.md` | Valor, backlog, CA |
| `tech-lead.md` | Viabilidad, dependencias, sizing |
| `software-architect.md` | Diseño, dominio, migraciones, ADRs |
| `software-engineer.md` | Implementación |
| `hexagonal-architect-reviewer.md` | Integridad de capas (adaptado: no forzar hexagonal) |
| `lead-designer.md` | Sistema visual / coherencia |
| `product-designer.md` | Jerarquía / conversión / valor |
| `ux-designer.md` | Usabilidad / a11y |

## Uso

1. Lee `STACK.md` (contexto del host).
2. Invoca el rol con el archivo de `.claude/agents/<rol>.md` como instrucción.
3. Escribe hallazgos en `docs/audits/`.

## Pipeline de auditoría recomendado

```
product-owner → tech-lead + software-architect → hexagonal-reviewer (adaptado)
             → lead/product/ux designer (producto vivo)
```
