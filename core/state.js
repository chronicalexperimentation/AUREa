/* Estado compartido de la app. Un único objeto: cualquier módulo lo importa y lee o modifica sus campos.
   data    : {notes:[], last}  todas las notas y tableros (y la última abierta)
   current : la nota abierta en el editor (o null)
   board   : el tablero abierto (o null)
   screen  : la pantalla visible (elemento .screen) */
export const S = { data:{notes:[],last:null}, current:null, board:null, screen:null };
