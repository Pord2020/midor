# Backup y restore operativo

Este procedimiento protege la base SQLite local de Midor. No reemplaza el
backup del vault Markdown, que sigue siendo la fuente de verdad del contenido.

## Límites de seguridad

- El snapshot usa `VACUUM INTO`, por lo que incluye transacciones confirmadas
  que todavía estén en WAL. No se debe copiar el archivo `.db` a mano.
- Snapshot y manifest quedan con permiso `0600`; el directorio de backups queda
  `0700`. El manifest se publica mediante rename atómico después de verificar
  el snapshot.
- Cada manifest registra tamaño, SHA-256, `integrity_check` y versión lógica de
  schema. Restore vuelve a validar todo antes de tocar la base viva.
- El SHA-256 detecta corrupción accidental; el manifest no está firmado y no
  demuestra autenticidad frente a alguien que pueda modificar ambos archivos.
- Al iniciar la hotfix, Midor migra las credenciales heredadas mediante
  copy→verify→delete antes del snapshot de migración. Los backups anteriores
  pueden contener claves duplicadas y deben tratarse como secretos.
- Este backup no incluye el vault ni `secrets.env`/Keychain. Respaldarlos exige
  procedimientos separados, cifrados y con acceso restringido.

## Crear y retener snapshots

Con `DATABASE_URL` configurado o usando la DB por defecto:

```bash
npm run db:backup
```

Con rutas explícitas y siete copias retenidas:

```bash
npm run db:backup -- \
  --db /ruta/Application\ Support/Midor/midor.db \
  --out /ruta/privada/midor-backups \
  --keep 7
```

`--keep` elimina solamente conjuntos completos creados por este comando. No
borra archivos ajenos, manifests inválidos ni snapshots huérfanos que requieran
revisión manual.

La app ejecuta un snapshot verificado al arrancar y, mientras permanece abierta,
cada 24 horas. Conserva 14 conjuntos completos en `MIDOR_APP_DATA/backups` (o
junto a la DB si no existe app-data). `MIDOR_DISABLE_AUTOMATIC_BACKUP=1` lo
desactiva explícitamente. Esta automatización local no sustituye una copia
off-site cifrada ni la monitorización del operador.

## Restaurar

1. Cerrar Midor por completo y comprobar que no quede el proceso Node/Tauri.
2. Elegir el archivo `*.manifest.json`; no apuntar directamente al `.sqlite3`.
3. Mantener una copia separada de la DB actual si se necesita rollback del
   propio restore.
4. Ejecutar:

```bash
npm run db:restore -- \
  --db /ruta/Application\ Support/Midor/midor.db \
  --manifest /ruta/privada/midor-backups/midor-backup-....manifest.json \
  --confirm-app-stopped
```

5. Arrancar la misma versión o una versión compatible de Midor y validar un
   recorrido sintético/propio. Un snapshot 0.1.7 puede migrar al iniciar 0.1.8;
   eso es recovery hacia adelante, no downgrade de la aplicación.

El flag `--confirm-app-stopped` es una declaración explícita, no detección del
proceso. La herramienta falla sin ese flag, ante manifest ajeno, hash/tamaño
distinto, SQLite corrupto, schema no soportado o nombre de DB diferente. En
esos casos no reemplaza la DB viva.

## Pruebas y canary

```bash
npm run test:backup
```

La suite crea DB temporales sintéticas y cubre WAL, permisos, manifest/checksum,
retención y restore fail-closed. El workflow semanal/manual
`.github/workflows/canary-desktop.yml` repite el restore drill y construye un
canary interno sin firma con una DB vacía generada. Conserva el artefacto 14
días; no publica release ni actualiza usuarios.

## Restore drill periódico

Al menos una vez por ciclo de release:

1. Crear un snapshot de una DB sintética o copia autorizada y aislada.
2. Restaurarlo a un host temporal con la app detenida.
3. Ejecutar `PRAGMA integrity_check`, arrancar la versión objetivo y recorrer
   apertura, búsqueda y sync sobre datos sintéticos.
4. Registrar manifest, SHA-256, versión probada, duración y resultado.

Un backup no se considera recuperable hasta superar este drill. Esta entrega no
prueba una restauración de datos reales ni autoriza acceder a ellos.
