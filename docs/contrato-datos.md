# Contrato de datos de la suite

Actualizado el 1 de enero de 2027. Es lo más caro de cambiar cuando ya hay datos reales: se aprueba en papel antes de programar cada paso. Los textos de la interfaz y los comentarios del código están en español.

## 1. Las apps y los nombres

| App | Qué es | Guarda datos propios |
|---|---|---|
| **Home** | El hub (lo que antes era AUREa). Tiene las vistas **Hoy**, **Agenda** (lista) y **Calendario** (mes). | No. Solo lee lo que cada tipo declara. |
| **Stylus** | Notas y tableros. Es lo único hecho. | Sí: notas, tableros, tarjetas. |
| **Matrix** | Hojas de cálculo «plug 'n play» (antes Slot y luego Grid). | Sí: tablas, columnas, filas. |

**Reminder ya no es una app**: es la vista de calendario de Home. Los nombres internos de los datos no cambian (`aurea.v1`, `users/{uid}/notes`…).

## 2. Objeto común

```
{ id, type, v, created, updated, deleted|null, space?, links[], ...datos del tipo }
```

- `type`: `'note'` | `'board'` (hoy se distingue con `kind`, que se mantiene durante la transición) | `'table'` | `'row'` (Matrix).
- `v`: versión del formato. La actual es 2; los datos v1 (sin `type`) se siguen leyendo.
- `space`: vacío = personal. Reservado desde ya para el espacio compartido entre dos personas.
- `links[]`: `{ to, updated, deleted|null }` (`to` = id, o `id/parte` para una tarjeta o casilla), guardados en el origen. «Quién me enlaza» se calcula en cada dispositivo.

## 3. Reglas

1. **Lo que se edita por partes se fusiona por partes**: tarjeta, fila, casilla, vínculo. Cada parte lleva su sello (`updated`) y, al borrarse, una lápida con caducidad.
2. **Nada que crezca sin límite va en un solo documento** (Firestore limita a 1 MiB). Cada fila de Matrix va en su propio documento. Las notas siguen siendo un documento, y las imágenes van aparte (sección 10).
3. **Lo simple que no se reconoce se conserva** (texto corto, número, sí/no), aunque esta versión no lo entienda. El HTML sigue saneándose.
4. **Migrar no destruye**: exportación previa, lectura de ambos formatos y borrado del viejo solo tras verificar el nuevo.
5. **Lo calculado no se guarda, se calcula**: totales, promedios, columnas calculadas y completados por meta. Se guarda la *orden* y se lee siempre a la vista (nada de fórmulas invisibles).
6. **Los sellos dependen del reloj de cada dispositivo** (`Date.now()`). Con dos personas deja de ser «no urgente»: valorar relojes híbridos antes de activar la colaboración.

## 4. Vencimientos y «hecho» (común a la suite)

Forma común: `{ due, dueT, done }` (`due` = instante; `dueT` = si lleva hora).

- **Stylus:** las notas y los tableros ya tienen `due`/`dueT`; las tarjetas, además, `done`. *Pendiente:* si una nota con fecha puede marcarse como hecha.
- **Matrix:** cualquier **casilla, fila o columna** puede marcarse como evento o tarea con vencimiento. Los estados predeterminados de casillas y columnas siguen siendo parte de Matrix (no se sustituyen por este «hecho»).
- **Meta:** una casilla o columna marcada como evento puede llevar una meta (`llegue a`, `supere`, una casilla comparada con otra, «todas llenas», «todas marcadas»). Un elemento está **completado** si: `done` manual **o** meta cumplida **o** algún contenedor (fila, columna) está hecho. El completado por meta es **calculado**, no guardado. Siempre se muestra el porqué («Completado: llegó a 500»).
- **Home marca en origen:** el registro de cada tipo declara si admite `done` y cómo. Al marcar un evento en Home se escribe en el dato de su app (en Matrix, en **la casilla de esa fecha**, no en la fila entera). Home tiene «Deshacer», y la app de origen puede mostrar «Marcado como hecho desde Home».

**Colores de urgencia** (reglas actuales de Stylus, `dueBadge`): rojo si faltan ≤ 2 días o ya venció; amarillo de 3 a 6 días; verde a partir de 7; gris si está hecho. En el calendario: pasado y hecho → gris; pasado y sin hacer → rojo. *Pendiente:* cómo tratar notas vencidas sin casilla de «hecho».

## 5. Registro de tipos

Cada tipo declara, en un módulo pequeño **solo de datos** que Home puede cargar sin cargar la interfaz de la app:
`title`, `preview`, `open` (ruta con `#`), `search` (texto buscable), `dates` (fechas que aporta) y, si procede, `done` (`get`/`set`).

## 6. Stylus (tal como está)

- **Nota:** `{id, title, html, created, updated, deleted|null, pinned, due|null, dueT, kind?}`. **Tablero:** `kind:'board'`, `html:''`, `cards[]`, `gone{}` (lápidas por tarjeta, 60 días, tope 300).
- **Tarjeta:** `{id, kind:'card', html, updated, x, y, w, h, c, shape, fold, done, due, dueT, img, imgFit, imgX, imgY, iar}`.
- **Resaltado:** marca `<mark data-h="1..8">` dentro del `html`. Se guarda el **número**, no el color; cada modo (Claro, Oscuro, Vela) lo pinta con la paleta de las tarjetas. El filtro solo deja pasar `mark` con `data-h` de 1 a 8.
- **Nube:** `users/{uid}/notes/{id}`; se sube lo que tiene sello (`max(updated, deleted)`) mayor que el conocido. Las tarjetas viajan dentro de su tablero; las lápidas definitivas son documentos con `purged:true`.
- **Claves locales:** IndexedDB `aurea`/`kv` (`aurea.v1`, `aurea.versions.v1`, `aurea.copia-v1`); `localStorage`: `aurea.settings.v1`, `aurea.purged.v1`, `aurea.dict.v1`, `aurea.dueSeen`, `aurea.hl.v1` (último color de resaltado).

## 7. Matrix (diseño, aún sin código)

- **Tabla** con columnas tipadas (texto, número, dinero, fecha, estado, vínculo a otro objeto). **El tipo lo elige la persona**; la app no lo deduce.
- **Fila = un documento.** Lleva sus casillas, un sello por casilla y lápidas por casilla borrada.
- **Dinero** en céntimos enteros. División por cero: guion con aviso, nunca un cero falso.
- **Casilla con operación:** si se escribe `1+2`, muestra `3` y al editarla vuelve a mostrar `1+2` (se guarda la operación). Solo en columnas de número o dinero, y solo con números escritos ahí.
- **Conexiones** («esta casilla lee de aquella columna»): se guardan **en un solo sitio, la casilla que calcula**. Enviar a otra tabla es lo mismo visto desde el origen. Sin círculos. Si el origen se borra, la conexión se marca como rota. Las dos puntas muestran una etiqueta.
- **Acciones:** listas guiadas de cuatro niveles — qué haces, con qué, cómo, dónde — con la frase a la vista.
- **Hecho y vencimiento:** sección 4.

## 8. Home (diseño)

- Sin datos propios. Vistas: **Hoy**, **Agenda** (lista) y **Calendario** (mes).
- Cada evento lleva el **símbolo de su app en una esquina** (señal principal, sirve sin color). Borde de color opcional como refuerzo (Stylus celeste, Matrix morado). El color de relleno es el de urgencia.
- En móvil, el mes muestra puntitos de color y al tocar un día aparece su lista debajo. Filtro por app.

## 9. Colaboración entre dos personas (diseño)

- Un único espacio compartido: cada objeto es «mío» o «nuestro» (`space`). Las colecciones personales no se tocan. Lo compartido iría en `spaces/{id}/…`.
- **Reglas de seguridad de Firebase:** lo más delicado; se escriben y se prueban antes de usarse. Cubren también las imágenes.
- **Dos personas en la misma nota a la vez:** sin resolver. Opciones: aceptarlo con aviso «alguien más está editando», fusionar por párrafos, o edición simultánea real (mucho trabajo). En tableros y tablas no hay problema: se fusionan por parte.

## 10. Nube y migración

- `users/{uid}/notes` **no se mueve ni se renombra**. Cada app nueva tendrá su colección.
- Es una app personal: al cambiar el formato, **exportar y abrir la app con conexión en todos los dispositivos antes de editar**.

**Imágenes** (`core/images.js`, `core/sync.js`)
- En la nube, cada imagen es un documento: `users/{uid}/images/{huella}` → `{ data, created }`. La huella es el SHA-256 de la imagen, así que la misma imagen se guarda una sola vez.
- En su lugar, la nota lleva una marca: un GIF transparente válido terminado en `#aurea:{huella}`. Una versión antigua de la app la ve como un hueco, pero no la pierde al editar.
- Primero suben las imágenes y después la nota. Las menores de 4000 caracteres se quedan dentro.
- **En el dispositivo la imagen sigue dentro de la nota** (y en las copias exportadas). Si aún no ha bajado, queda la marca y se completa sola.
- Las notas antiguas se separan la próxima vez que se editan; no se reescribe nada de golpe.
- Si las reglas de Firestore no permiten `images`, las notas suben como antes, con la imagen dentro, y Ajustes lo dice. Reglas propuestas: `docs/firestore.rules`.
- *Pendiente:* las imágenes que ya nadie usa no se borran de la nube. Borrarlas sin riesgo exige saber que ningún dispositivo sin conexión las necesita.

## 11. Decisiones abiertas

1. ¿Una nota con fecha puede marcarse como hecha? (y cómo se ven las vencidas sin casilla)
2. ¿Lo enviado a otra tabla es siempre en vivo, o puede ser una copia fija?
3. Cómo filtra Matrix: ocultar, atenuar o mover.
4. Colaboración: relojes, reglas de seguridad y notas simultáneas.
5. Copiar un texto resaltado dentro de la app: hoy pegar entra siempre como texto plano, así que se pierde el resaltado.

## 12. Pasos de la Fase 2

- [x] 1. Contrato y conservación de campos simples (`extras` en `core/sanitize.js`).
- [x] 2. Fusión genérica por partes: `mergeParts` y `mergeLinks` en `core/merge.js`.
- [x] 3. Registro de tipos: `core/types.js`; lo de Stylus, en `apps/stylus/types.js`.
- [x] 4. Formato v2: `core/format.js`. Ver «Cómo se migra», abajo.
- [x] 5. Vínculos (`core/links.js`, todavía sin interfaz) y búsqueda común (`core/search.js`).
- [x] 6. Kit de interfaz en `ui/` (`tokens.css`, `kit.css` y módulos), con muestra en `ui/demo.html`.

**Cómo se migra a v2.** Al abrir la app, cada dispositivo guarda una copia intacta de sus datos (IndexedDB, clave `aurea.copia-v1`; se exporta desde Ajustes → Copias) y después añade `type`, `v` y `links`. Si la copia no se puede guardar, no se migra y la app sigue con v1. No se borra nada: `kind` se mantiene y los sellos no cambian. La nube no se reescribe de golpe: cada nota sube en v2 la próxima vez que se edita.

**Búsqueda.** No hay un índice guardado: se recorre el texto en memoria, que es suficiente para el tamaño previsto. Si Matrix crece mucho, se revisa.
