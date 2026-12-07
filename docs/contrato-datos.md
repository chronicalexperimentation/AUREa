# Contrato de datos de AUREa

## Objeto común
`{ id, type, v, created, updated, deleted|null, links[], ...datos del tipo }`
- `type`: 'note' | 'board' (después 'table', 'event'). `kind` se mantiene durante la transición.
- `v`: versión del formato. La actual es 1 (sin `type`); la nueva, 2.
- `links`: `{ to, updated, deleted|null }`. Se guardan en el origen; «quién me enlaza» se calcula en cada dispositivo.

## Reglas
1. Lo que se edita por partes (tarjetas, filas, vínculos) se fusiona por partes, con sello y lápida.
2. Nada que crezca sin límite va en un solo documento. Cada fila de Slot tendrá el suyo.
3. Lo simple que no se reconoce (texto corto, número, sí/no) se conserva.
4. Migrar no destruye: exportar antes, leer ambos formatos y retirar lo viejo solo tras verificar.

## Nube
`users/{uid}/notes` no se mueve ni se renombra. Cada app nueva tendrá su colección.

## Registro de tipos
Cada tipo declara: `title`, `preview`, `open`, `search`, `dates`.

## Uso
App personal: al cambiar el formato, exportar y recargar todos los dispositivos con conexión antes de editar.

## Pasos
- [x] 1. Contrato y conservación de campos simples.
- [ ] 2. Fusión genérica por partes (a partir de mergeBoardCards), con pruebas.
- [ ] 3. Registro de tipos.
- [ ] 4. Migración a v2 (con exportación previa).
- [ ] 5. Vínculos e índice de búsqueda.
- [ ] 6. Kit de interfaz en ui/.
