# Guía de migración a producción

Esta guía es un procedimiento futuro. No se ha aplicado a Firebase de producción. Ensaya primero cada paso en un proyecto de Firebase separado con datos ficticios.

## 1. Preparar una ventana de cambio

1. Confirma la aprobación del propietario y congela temporalmente los cambios de contenido.
2. Anota el SHA de la versión desplegada y el estado de la rama/PR. Mantén disponible el artefacto anterior de GitHub Pages.
3. Usa una cuenta administradora ya autorizada. No crees cuentas, cambies roles ni guardes contraseñas en archivos de migración.

## 2. Crear copias de seguridad

1. Exporta una copia completa de Realtime Database desde Firebase Console y guárdala fuera del repositorio, con acceso restringido.
2. Exporta/copia también las reglas vigentes de Realtime Database desde la consola.
3. Registra los nombres de las rutas actuales de cartas, configuración, roles y adjuntos; verifica que el archivo exportado sea legible y tenga un tamaño plausible.
4. Conserva una copia independiente del frontend actualmente publicado y del SHA correspondiente.
5. No guardes estas copias, UID privados, credenciales ni exportaciones en GitHub, capturas o artefactos públicos.

## 3. Ensayar antes del cambio real

1. Restaura una copia saneada en un proyecto de prueba, sustituyendo identificadores y todo contenido personal por datos ficticios.
2. Aplica las reglas candidatas y ejecuta la suite de Emulator y las comprobaciones SDK/REST.
3. Simula publicación, lectura autorizada, retirada y recuperación tras recarga. Verifica los 24 días existentes y el acceso de ambas clases de usuario.
4. Confirma que las reglas actuales dejan denegadas las lecturas en raíz, nodos padre, eventos futuros, retirados y borradores para la cuenta lectora.

## 4. Aplicar reglas y configuración

1. En Firebase Console, publica el archivo completo de reglas revisado para la versión aprobada. No edites reglas parciales a mano durante el cambio.
2. Comprueba inmediatamente que la lectora aún puede iniciar sesión y abrir una carta de prueba ya disponible, y que un lector no puede leer `eventSchedule`, `eventPublications`, `eventDrafts` o `eventDiscoveries` como nodos superiores.
3. Mediante una actualización parcial autenticada como administrador, inicializa solamente las rutas nuevas necesarias. No reemplaces `/`, `settings`, `publications`, `drafts` ni ningún nodo existente.
4. Mantén todo evento nuevo en estado `draft`; prepara su identificador opaco, posición única y revisión. Las fechas y el contenido se introducen únicamente mediante el editor privado.
5. Antes de publicar, confirma que publicación, revisión, fecha y posición coinciden. Publica detalles primero, cambia el estado y, al final, crea la posición de descubrimiento. El lector no debe obtener acceso antes de que Firebase autorice esa posición.
6. Publica el frontend aprobado en GitHub Pages solo después de comprobar el SHA, la configuración pública de Firebase y el artefacto. La configuración pública no contiene contraseñas; Firebase Rules sigue siendo la frontera de autorización.

## 5. Comprobaciones posteriores

Con cuentas de prueba autorizadas, ejecuta las comprobaciones y guarda resultados fuera de cualquier repositorio público:

- Lector autenticado: lectura de posición disponible y de detalles/adjuntos autorizados.
- Lector autenticado: denegación de posición futura, borrador, retirado, identificador aleatorio inexistente y nodos superiores, tanto por SDK como por REST.
- Sin autenticar: denegación de contenido.
- Administrador: CRUD de borrador, vista previa, publicación y retirada; no modificar roles accidentalmente.
- Sitio: login persistente, 24 sobres y cartas históricas, adjuntos bajo demanda, refresco al recuperar foco/conexión y consola sin errores.
- Privacidad: buscar títulos/datos de prueba del evento en recursos públicos, fuente compilada, almacenamiento local, logs y respuestas no autorizadas.

No adelantes el reloj de producción para probar una apertura: el reloj del servidor decide. Usa únicamente el emulador para instantes límite.

## 6. Reversión

1. Detén nuevas publicaciones desde el panel.
2. Retira cada posición publicada mediante la operación de retirada y verifica desde una sesión lectora que Firebase deniega tanto posición como detalles y adjuntos.
3. Revierte GitHub Pages al artefacto/commit anterior desde el flujo de Pages, sin tocar las cartas ni los usuarios.
4. Si necesitas restaurar datos, compara la exportación con el estado actual y restaura rutas puntuales. No importes la copia completa sobre la base viva: podría borrar cartas, roles o cambios válidos posteriores.
5. Mantén las reglas restrictivas mientras existan datos nuevos. Solo restaura reglas antiguas después de retirar y verificar todas las rutas nuevas y de revisar que las reglas antiguas no permitan leer restos.
6. Comprueba nuevamente login, las 24 cartas, roles y lecturas denegadas. Documenta el SHA y las rutas cambiadas para un reintento.

## Límites operativos

La implementación tiene tres posiciones genéricas; no aumentes capacidad en producción hasta ampliar y probar el conjunto fijo de consultas y reglas. GitHub Pages es público y las reglas de Firebase, no la ocultación visual, protegen el contenido. La disponibilidad de Actions y Pages puede retrasarse; la publicación de un evento depende siempre de la hora y reglas del servidor.
