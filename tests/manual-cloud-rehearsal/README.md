# Ensayo manual de migración (pendiente)

Este paquete contiene material para un ensayo manual con datos y cuentas exclusivamente ficticios. El ensayo no se ha ejecutado desde este entorno. Los resultados reportados de cierre/reapertura y restauración siguen pendientes; no se deben dar por verificados.

No hay permisos de este trabajo para acceder a Firebase Cloud. Ejecuta estos pasos solo en una instancia aislada que el responsable haya identificado expresamente como entorno de ensayo. No uses producción, Pages ni credenciales/datos reales. Los archivos no contienen credenciales ni UID precargados.

## Material

- `legacy.rules.json`: reglas previas para un baseline sintético.
- `migration.rules.json`: reglas candidatas; debe coincidir con `database.rules.json` antes del ensayo.
- `generate-data.html`: generador local sin red. Solicita UID de cuentas de ensayo ficticias, usa un calendario sintético y crea tres aperturas relativas al momento de generación.
- `browser-probe.html`: cliente REST con destino restringido al host de prueba configurado. Tokens de acceso y renovación viven solo en memoria de la pestaña; se limpian al cerrar sesión o al salir.

## Preparación y puntos de parada

1. Confirma con el responsable el proyecto y host exactos del entorno aislado, las dos cuentas sintéticas y que no contiene datos ajenos al ensayo. Si cualquiera de esas comprobaciones falla o es ambigua, detente.
2. Exporta el árbol y las reglas actuales a una ubicación segura fuera del repositorio. Verifica que los archivos se pueden leer y que el proyecto de destino puede restaurarse. Detente si no hay una copia recuperable.
3. Genera el baseline con UID sintéticos de las cuentas de ensayo. Inspecciona que solo contiene el calendario de 24 posiciones ficticias, borradores vacíos y una carta sintética. Guarda la copia y registra una suma de comprobación.
4. Solo con la confirmación de aislamiento, carga el baseline en la raíz y aplica `legacy.rules.json`. Comprueba conteos y rol de ambas cuentas. Si cualquier valor no coincide, detente y restaura el respaldo.
5. Ejecuta las comprobaciones del probe para anónimo, lector y admin. Un 200 de admin sobre un ID ficticio inexistente significa únicamente que la regla administrativa permite esa ruta: el resultado vacío no acredita que el lector tenga acceso.
6. Genera un snapshot migrado justo antes de usarlo, inspecciónalo y valida que contiene las mismas 24 posiciones y exactamente tres eventos ficticios con identificadores opacos. Confirma el host exacto una vez más antes de cualquier importación.
7. Solo tras pasar los puntos anteriores, reemplaza el árbol del entorno aislado por ese snapshot y aplica `migration.rules.json`. Comprueba reglas, estructura y lecturas/denegaciones antes de dejar abierta la sesión.

## Verificación focalizada

- Prueba las tres posiciones por orden: eventos vencidos según Firebase, siguiente evento futuro, contenido/media solo tras su posición autorizada. Mantén lector y admin en sesiones distintas; confirma que un anónimo no accede a contenido.
- En el probe, usa “Comprobar permisos” y el sondeo. Un fallo de detalle debe volver a intentarse y solo se marca la posición tras validar el detalle. Repite con desconexión/reconexión, cierre y nueva sesión. No adelantes el reloj del dispositivo para conceder acceso.
- Mantén la pestaña abierta más de la duración ordinaria de una sesión y verifica renovación tras respuesta 401. El probe no guarda tokens en almacenamiento web, historial de logs ni capturas.
- Si dos o más eventos se vuelven accesibles durante una reconexión, valida el orden y la transición de portada. Comprueba reapertura y recarga. Repite una prueba de borde de medianoche en Europe/Madrid con fechas sintéticas y confirma que el backend, no el reloj local, decide el acceso.
- Registra cada resultado, incluido fallo, omisión o interrupción, sin copiar credenciales, UID, contenido privado o datos personales al repositorio.

## Restauración y reversión segura

1. Cierra sesión en el probe y confirma que se han borrado credenciales en memoria. Exporta el estado final del ensayo solo a la ubicación segura designada.
2. Restaura primero el árbol sintético anterior desde el respaldo validado y después restaura sus reglas guardadas. Si falla cualquiera de las dos operaciones, detente y pide al responsable que mantenga el entorno aislado.
3. Valida conteos, calendario de 24 posiciones y permisos anónimos/lector/admin contra el baseline. Compara la suma de comprobación si el formato exportado la permite.
4. Conserva el respaldo anterior hasta que el responsable confirme por separado la verificación de restauración. No publiques, despliegues ni ejecutes estos pasos sobre producción.

Este documento es un plan genérico; no certifica que el ensayo, el cierre/reapertura, la reversión o la restauración hayan ocurrido.

## Puerta de despliegue (solo documentación)

Antes de proponer un despliegue futuro, valida la suite completa en Emulator y revisa reglas, diff, estructura exportada y respaldo legible. Compara los 24 slots del calendario y comprueba lector/anónimo contra fixtures sintéticos. Cualquier diferencia detiene el cambio. Conserva una copia verificable de las reglas y datos previos, define quién puede ejecutar y revertir, y documenta el criterio de parada antes de iniciar una ventana aprobada. Tras un despliegue autorizado, vuelve a validar reglas y permisos y compara los 24 slots; si hay error, restaura el estado anterior desde el respaldo validado y comprueba permisos antes de reabrir el acceso. Esta puerta no autoriza ni ejecuta despliegue.
