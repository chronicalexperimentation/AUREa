# Comprobación manual

Lo que las pruebas automáticas no pueden ver: dedos, teclado en pantalla y la nube de verdad.

## Antes de publicar la versión con formato v2

- [ ] En cada dispositivo, con la versión **actual**: Ajustes → Exportar todas las notas. Guardar el archivo fuera del dispositivo.
- [ ] Publicar y abrir la app con conexión en **todos** los dispositivos antes de editar.
- [ ] Están todas las notas y tableros, con su texto, colores, imágenes y fechas.
- [ ] Ajustes → Exportar la copia anterior descarga un archivo.
- [ ] Editar una nota: el estado de la nube vuelve a «Sincronizado con Google». Si se queda en «Pendiente», las reglas de Firestore pueden estar rechazando los campos nuevos.

- [ ] Comparar las reglas de Firestore con `docs/firestore.rules`.
- [ ] Añadir una foto a una nota: el estado dice «Sincronizado con Google», sin mencionar reglas, y la foto aparece en el otro dispositivo.

## Lo básico (móvil y ordenador)

- [ ] Crear una nota, escribir, cerrar la app y volver a abrirla: el texto sigue.
- [ ] Crear un tablero, añadir tarjetas, moverlas y cambiar su tamaño y color.
- [ ] Borrar una tarjeta y una nota, y deshacer las dos.
- [ ] Papelera: restaurar una nota y eliminar otra para siempre.
- [ ] Exportar todo e importarlo: no se duplica ni falta nada.
- [ ] Buscar una palabra que solo esté dentro de una tarjeta: sale su tablero.
- [ ] Claro, Oscuro y Vela: todo se lee bien.
- [ ] Modo avión: la app abre, se puede escribir y al volver la conexión se sube.
- [ ] Cerrar sesión y volver a entrar.

## Entre dos dispositivos

- [ ] Editar tarjetas **distintas** del mismo tablero, una de ellas sin conexión: al reconectar están las dos en ambos.
- [ ] Borrar una tarjeta en uno: desaparece en el otro y no vuelve.
- [ ] Resaltar texto y marcar una casilla: llega al otro dispositivo.

## Solo en el móvil

- [ ] Pulsación larga en una palabra: la barra sale al soltar, no a mitad, y no aparece el menú contextual.
- [ ] Las asas de selección se pueden arrastrar y la barra vuelve a salir.
- [ ] Copiar, Cortar, Pegar, Ampliar selección y Seleccionar todo.
- [ ] La barra cabe en la pantalla más estrecha que tengáis.
- [ ] Resaltar: se distingue el color en la punta del icono.
- [ ] Tocar la casilla de una tarjeta la marca sin abrir el editor.
- [ ] El gesto «atrás» cierra el panel, el menú de fecha y la hoja de una tarjeta.
- [ ] Con el teclado abierto, la línea que se escribe queda a la vista.
