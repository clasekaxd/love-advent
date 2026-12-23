# Prototipo de posiciones con autorización temporal

Este prototipo está deliberadamente aislado: `positions.rules.json` solo se carga desde `tests/position-prototype.test.js` en Firebase Emulator. No reemplaza `database.rules.json`, el frontend ni el backend de la aplicación.

Cada posición genérica contiene únicamente un ID opaco y una revisión. La regla de lectura de la posición obtiene el evento asociado desde ese nodo y compara el timestamp privado en `schedule` con `now`. También exige estado `published` y coherencia de revisión. La lectura del contenido aplica la misma fecha, estado y comprobación contra la posición. `schedule` y `drafts` son solo de administración; los nodos raíz no conceden lectura. Un nodo futuro, retirado o inexistente se deniega.

La prueba usa una posición publicada ya vencida, una futura, una retirada y una inexistente, todo con datos ficticios. El cliente no envía ni controla una fecha: el emulador aplica `now`. REST usa un ID token emitido por Firebase Auth Emulator. Las lecturas REST denegadas para posiciones futuras, retiradas e inexistentes responden igual (`401`, `Permission denied`), aunque un observador puede distinguir el acceso permitido de los denegados, como es necesario para descubrir publicaciones ya desbloqueadas.

Ejecutar con `npm run test:positions`. Este prototipo comprueba accesos individuales y no incluye todavía un cliente de descubrimiento periódico ni sincronización de calendario. No debe promoverse a producción hasta revisar límites de cantidad de posiciones, transacciones de publicación/retiro, límites de lecturas REST, y suite completa de seguridad.
