# Plan de la suite: traspaso para una sesión nueva

Actualizado el 1 de enero de 2027. Está escrito para entenderse sin haber visto las conversaciones anteriores. Va junto a `docs/contrato-datos.md`, que es el contrato de datos y conviene leer después de este.

## 1. Qué es esto y qué se quiere lograr

Una suite sencilla de apps, de uso **personal y para dos personas** (el usuario y alguien más), parecida en espíritu a Google Workspace pero más simple. Interfaz y textos **en español**; los comentarios del código también.

| App | Qué es | Estado |
|---|---|---|
| **Home** | El hub (antes AUREa). Vistas Hoy, Agenda y Calendario de lo que hay en las demás. | Diseño en papel |
| **Stylus** | Notas y tableros. | **Hecho** (falta pulido) |
| **Matrix** | Hojas de cálculo «plug 'n play» (antes Slot y luego Grid). | Diseño en papel |

**Reminder ya no existe como app**: es la vista de calendario de Home, sin datos propios. Para quien la usa es una sola app, instalada una vez, con el código repartido en módulos. La suite es pequeña y no se espera que crezca mucho.

## 2. Principios de diseño (no se pierden)

- Movimiento reducido (`prefers-reduced-motion`); gesto «atrás» de Android (historial del navegador para cerrar paneles y hojas); bordes seguros del notch (`env(safe-area-inset-*)`); háptica suave (`buzz`); accesibilidad (`aria`, `inert`, roles de menú).
- Tema **Claro, Oscuro y Vela**, con tokens CSS, aplicado en el `<head>` antes de pintar. Clave de ajustes `aurea.settings.v1`. Tipografías: Inter, Literata y EB Garamond.
- Funciona sin conexión y sincroniza sin fricción. Lo que llega de la nube se sanea antes de usarse.
- **Matrix: «imagina Excel, pero hace exactamente lo que quieres sin saber usar fórmulas».** Lo que ves es lo que hay: nunca fórmulas invisibles, siempre se lee qué hace cada cosa.
- Las piezas comunes (tokens, menús, hojas, barra de selección, avisos) deben reutilizarse entre apps, no copiarse.

## 3. Estado actual del código

```
index.html              cáscara (176 líneas)
sw.js                   service worker; cachea todos los módulos (versión aurea-shell-v13)
core/                   cloud.js (puente sin dependencias), sync.js (Firebase), storage.js,
                        sanitize.js (clean, cleanCards, cleanGone, extras), merge.js,
                        versions.js, state.js
ui/                     estilos.css (tokens y piezas), theme.js, toast.js, haptics.js
apps/stylus/            main.js (609), board.js, editor.js, format.js, context.js, due.js,
                        panel.js, remote.js, backup.js, speller.js, text.js, icons.js
docs/                   contrato-datos.md, plan-traspaso.md
tests/                  *.cjs (Playwright + Chromium, sin red)
```

**Fase 1 (partir Stylus en módulos) está cerrada.** `main.js` quedó en 609 líneas (el límite era ~600). El editor se repartió en `editor.js`, `format.js` y `context.js`, que comparten nombres con `main.js` a través de un objeto `hub` (unos 85 nombres: separados en archivos pero aún muy acoplados). La nube se conecta por `core/cloud.js`, que no importa nada: **si Firebase no carga, la app abre igual** (antes salía una pantalla de error encima).

**Hecho después de la Fase 1**
- Paso 1 de la Fase 2: contrato y conservación de campos simples desconocidos.
- **Barra de selección en móvil:** Copiar, Cortar y los tres puntitos (Pegar, Ampliar selección, Seleccionar todo, Resaltar). La pulsación larga sobre una palabra ya no abre el menú contextual en táctil; la barra sale cuando la selección se queda quieta. Corregido un bloqueo: el móvil cancela el gesto (`pointercancel`) al empezar a seleccionar.
- **Resaltar:** marca `<mark data-h="1..8">`, ocho colores por modo (los de las tarjetas), botón con icono de resaltador cuya punta toma el último color; al tocarlo abre la paleta.
- **Casillas del tablero** se marcan sin abrir el editor.
- Menú contextual con Seleccionar y Seleccionar todo.

**Pruebas** (`npm test`; cada una se puede correr con `node tests/<nombre>.cjs .`): `smoke`, `board`, `remote`, `editor`, `editor-extra`, `sync` (Firebase simulado), `seleccion`, `resaltar`. Además `tests/undef.cjs` busca nombres sin definir. **Todas pasan, pero solo en Chromium simulado y sin red.** No hay prueba automática de las asas de selección ni del teclado en pantalla.

## 4. Lo que falta verificar

- **En un teléfono real:** la barra de selección (no salía en móvil; se corrigió, sin ver funcionar), las casillas del tablero y Resaltar (¿se distingue la punta del icono a tamaño real? ¿cabe la barra en pantallas estrechas? ocupa ~328 px).
- La sincronización con Firebase real ya se probó con dos dispositivos y funciona. Lo posterior (campos desconocidos, resaltado, casillas) no.
- `npm install && npm run lint`: ESLint está configurado y **nunca se ha corrido**.
- Correr todo contra el repositorio real del usuario: la carpeta de trabajo de las sesiones anteriores se reiniciaba y el proyecto se reconstruyó a partir de paquetes.

## 5. Decisiones de producto tomadas

**Stylus:** barra de selección en móvil con «más opciones»; resaltar (8 colores por modo, último recordado); «Extraer» (mandar texto seleccionado a otra app) **sin definir** — la propuesta con vínculos y detección automática no convenció; se exploró «Enviar a» rápido y una bandeja, sin elegir.

**Matrix**
- Razón de existir: **gastos, inventario y base de datos de clientes.** Más completa que las otras apps.
- La persona toca y elige; la app **no adivina** tipos. Chips de sugerencia aceptados (proponen, no hacen nada sin tocarse).
- Menú de listas guiadas de cuatro niveles (qué haces → con qué → cómo → dónde), con scroll propio; la frase queda a la vista.
- Aritmética primero (suma, resta, multiplicación, división, promedio), por columna y entre columnas. Después: mover o duplicar datos entre tablas y gráficos que se recalculan.
- Escribir `1+2` en una casilla da `3`; al editar vuelve a `1+2`.
- Conexiones entre tablas, guardadas en un solo sitio. Casillas, filas y columnas pueden ser eventos con vencimiento y completarse por una **meta** (calculado). Ver el contrato.

**Home**
- Vistas Hoy, Agenda (lista) y Calendario (mes). Color = urgencia, con las reglas de Stylus. Símbolo de la app en una esquina; borde de color opcional.
- Marcar «hecho» desde Home se escribe en la app de origen, con «Deshacer».

**Suite:** colaboración solo entre dos personas (espacio compartido); la nube se queda como está y cada app nueva tiene su colección; hospedaje estático en Firebase Hosting (propuesto); iconos: el ocre y crema actuales, y se estudiaron tres familias (dibujos, iniciales, símbolos con forma de letra) sin elegir.

## 6. Fases (estado y lo que sigue)

- **Fase 0** (preparar el terreno): hecha en lo esencial. Falta exportación de seguridad de los datos reales antes de tocar almacenamiento y una **lista de comprobación manual** escrita (crear nota, editar, tablero, mover tarjetas, borrar y deshacer, papelera, importar y exportar, sesión, cambio de tema, sin conexión, **selección y resaltado en móvil**).
- **Fase 1:** cerrada.
- **Fase 2** (núcleo y contrato): paso 1 hecho. Siguen los pasos 2 a 6 del contrato. Primero se **actualiza y aprueba el contrato** (este cambio), y solo después se programa.
- **Fase 3** (adjuntos): imágenes fuera del HTML (base64 → huella en IndexedDB + Firebase Storage), con reglas de Storage, migración reversible y exportación previa.
- **Fase 4** (Home): cáscara con rutas `#/…`, vistas Hoy, Agenda y Calendario, búsqueda global, vínculos visibles, papelera y avisos comunes, un solo `sw.js`, prueba como PWA y sin conexión.
- **Fase 5** (Matrix): **antes de programar, un prototipo de interfaz** en un solo archivo, con datos de mentira y la misma forma que el contrato. Resuelve: tipo de columna, alta de filas en móvil, tabla grande en teléfono, totales, filtro.
- *(La antigua Fase 6, Reminder, desaparece: queda dentro de la Fase 4.)*

**Pendientes sueltos de Stylus:** tachado, enlaces y color de texto (sin confirmar cuáles); «detallitos de calidad de vida» que el usuario mencionó y nunca enumeró; descargar dependencias de terceros (Firebase, diccionarios, fuentes); zoom de tableros grandes (usar `transform: scale`); fechas de Stylus marcadas como «hecho» en notas.

## 7. Reglas de trabajo

1. Pasos pequeños, un commit por paso. Antes de un cambio grande, commit.
2. **No pegar archivos enteros reescritos a ciegas.** Parches pequeños verificados con linter y pruebas.
3. **Los datos del usuario son lo primero.** Toda migración: exportación previa, lectura de ambos formatos, y borrar lo viejo solo tras verificar.
4. No cambiar el diseño ni la sensación mientras se refactoriza.
5. Probar de verdad y decir claramente **qué se probó y qué no**. Lo táctil y la sincronización solo se dan por buenos en dispositivos reales.
6. **El usuario quiere conversar y decidir antes de que se programe un cambio grande.** Preguntar antes de decisiones irreversibles (formato en la nube, reglas de Firestore o Storage, nombres de colecciones). Cuando pide «darle vueltas», no se programa.
7. Interfaz y textos en español, con el tono actual. Sin dependencias de terceros nuevas; las que haya, locales.
8. Mantener este documento y el contrato al día al terminar cada paso.

## 8. Riesgos

- Construir un núcleo enorme antes de que exista la segunda app: extraer solo lo que Stylus ya hace y Matrix seguro necesitará (el contrato es la excepción).
- Acoplamiento por `hub`: reducirlo poco a poco, sin reescrituras.
- Colaboración entre dos: relojes desajustados, reglas de seguridad y notas editadas a la vez.
- Probar lo táctil solo en Chromium simulado. Un fallo real de móvil ya se escapó una vez.
- Alcance: proyecto de una sola persona; terminar bien Stylus y el núcleo antes de llenar Matrix.

## 9. Preguntas abiertas

1. ¿Las notas con fecha pueden marcarse como hechas? ¿Cómo se ven las vencidas sin casilla?
2. ¿Lo enviado entre tablas es siempre en vivo o puede ser copia fija?
3. Filtro de Matrix: ocultar, atenuar o mover.
4. Extraer: ¿qué debe hacer exactamente?
5. ¿Tachado, enlaces y color de texto?
6. Iconos definitivos y cómo renombrar la app instalada (Home, Stylus).
7. ¿Se quiere algún día un `.exe`? Camino probable: instalar desde el navegador, o Tauri. Exige incluir las dependencias en local y resolver el inicio de sesión con Google fuera de ventanas incrustadas.
8. ¿Se publicará la suite? Si es así, comprobar que los nombres no choquen con otros productos.

## 10. Primer mensaje sugerido para la sesión nueva

> Lee `docs/plan-traspaso.md` y `docs/contrato-datos.md`. No cambies código todavía. Corre `npm install`, `npm test` y `npm run lint`, dime qué falla y qué falta, y propón la lista de comprobación manual de la Fase 0. Después seguimos con el paso 2 de la Fase 2 cuando yo lo apruebe.
