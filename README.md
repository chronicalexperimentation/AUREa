# AUREa

> *Tú escribe. AUREa se encarga del resto.*

Aplicación web progresiva (**PWA**) de notas minimalista y autocontenida en un único archivo HTML, diseñada para ofrecer una superficie de escritura limpia donde las herramientas aparecen y se retiran según el contexto.

## Características
- **Enfoque en la escritura:** interfaz sobria con tipografía editorial (`Literata` para lectura/escritura y `Inter` para controles), tema claro cálido y modo oscuro en tonos ámbar y marrón (`prefers-color-scheme` y soporte explícito de tema).
- **Cursor y barra contextual (`#tool`):** cursor personalizado y menú flotante junto al cursor con acceso rápido a viñetas, listas numeradas, casillas de verificación (incluyendo marcado con `Ctrl+Enter` o clic), encabezados, formato en línea (negrita, cursiva, subrayado) y deshacer/rehacer.
- **Gestión de notas y papelera:** creación con flujo de título, edición en vivo, panel lateral deslizable, papelera con restauración, eliminación con confirmación y aviso con opción de deshacer.
- **Almacenamiento local y soporte PWA:** guarda las notas en `localStorage` (`aurea.v1`), solicita persistencia de almacenamiento (`navigator.storage.persist()`) e incluye `manifest.webmanifest`, `sw.js` e iconos (`192x192`, `512x512` y *maskable*).
- **Atajos y accesibilidad:** atajos de teclado (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Y`, `Ctrl/Cmd+B/I/U`, `Ctrl/Cmd+S`, `Alt+P`, `Alt+N`, `Escape`), soporte para `CloseWatcher` y respeto a `prefers-reduced-motion`.

## Estructura del proyecto
- `index.html` — Aplicación completa (estilos CSS, marcado y lógica en JavaScript vanilla).
- `manifest.webmanifest` — Configuración de la PWA en español (`standalone`, iconos y colores de tema).
- `sw.js` — *Service Worker* para soporte offline/caché.
- `icon-192.png`, `icon-512.png`, `icon-maskable.png` — Iconos de la aplicación.

## Ejecución
Al registrar un *Service Worker* (`sw.js`), conviene servir el directorio desde un servidor local o un hosting estático (como GitHub Pages) en `http://localhost` o `https://`.
