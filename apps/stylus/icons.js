/* Iconos que comparten el panel y otras partes de Stylus. Los dos primeros se toman del HTML. */
const $ = id => document.getElementById(id);
export const GEAR_SVG=$('setToggle').querySelector('svg').outerHTML;
export const ICON_TRASH=$('trashToggle').querySelector('svg').outerHTML;
export const ICON_PIN='<svg viewBox="0 0 20 20" fill="currentColor" stroke="none"><path d="M7 3h6l-.8 5.2 2.3 2.3V12H10.8v5H9.200v-5H5.500v-1.500l2.300-2.300z"/></svg>';
export const ICON_DOTS='<svg viewBox="0 0 20 20"><path d="M5 10h.01M10 10h.01M15 10h.01" stroke-width="2.6"/></svg>';
