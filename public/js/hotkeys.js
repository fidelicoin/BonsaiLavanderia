'use strict';

// Atajos de teclado globales. El modificador principal ("Mod") es ⌘ (metaKey) en Mac
// y Ctrl en Windows/Linux; el manejador lo resuelve en runtime y la vista de Ayuda
// pinta el rótulo correcto según el sistema (App.isMac). Las acciones se apoyan en la
// UI existente (window.go, clic sobre botones reales) para no duplicar lógica.

window.Hotkeys = (function () {
  const A = window.App;

  const focusSearch = () => {
    const i = A.$('#quicksearch');
    if (i) { i.focus(); i.select(); return true; }
    return false;
  };
  // Dispara el clic de un botón si existe en la vista actual (atajos contextuales).
  const clickIf = (sel) => { const el = A.$(sel); if (el) { el.click(); return true; } return false; };
  const goView = (v) => { if (window.go) { window.go(v); return true; } return false; };

  // section/desc se usan en la tabla de Ayuda. code es e.code (independiente de la
  // distribución del teclado). keyLabel es lo que se muestra en el chip.
  const BINDINGS = [
    { id: 'search',     section: 'Navegación',  mod: true,  code: 'KeyK',  keyLabel: 'K',     desc: 'Buscar pedido o cliente',       run: focusSearch },
    { id: 'entrada',    section: 'Navegación',  mod: true,  code: 'KeyN',  keyLabel: 'N',     desc: 'Recibir ropa (nuevo pedido)',   run: () => goView('entrada') },
    { id: 'salida',     section: 'Navegación',  mod: true,  code: 'KeyE',  keyLabel: 'E',     desc: 'Entregar ropa',                 run: () => goView('salida') },
    { id: 'ordenes',    section: 'Navegación',  mod: true,  code: 'KeyL',  keyLabel: 'L',     desc: 'Ver pedidos',                   run: () => goView('ordenes') },
    { id: 'corte',      section: 'Navegación',  mod: true,  code: 'KeyB',  keyLabel: 'B',     desc: 'Corte de caja',                 run: () => goView('corte') },
    { id: 'ayuda',      section: 'Navegación',  shift: true, code: 'Slash', keyLabel: '?',    desc: 'Abrir Ayuda',                   run: () => goView('ayuda') },
    { id: 'save-print', section: 'Recibir ropa', mod: true, code: 'Enter', keyLabel: 'Enter', desc: 'Guardar e imprimir',            run: () => clickIf('#save-print') },
    { id: 'save-only',  section: 'Recibir ropa', mod: true, code: 'KeyS',  keyLabel: 'S',     desc: 'Guardar sin imprimir',          run: () => clickIf('#save-only') },
  ];

  // ¿El modificador principal está activo según el sistema?
  const modActive = (e) => (A.isMac ? e.metaKey : e.ctrlKey);
  const isTyping = () => {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  };

  function match(e, b) {
    if (e.code !== b.code) return false;
    if (!!b.mod !== modActive(e)) return false;
    // Cuando el atajo NO usa Mod, no debe dispararse al escribir (ej. "?").
    if (!b.mod && !modActive(e)) { if (isTyping()) return false; }
    if (!!b.shift !== e.shiftKey) return false;
    if (!!b.alt !== e.altKey) return false;
    // Evita falsos positivos: si pide Mod, no exigir el otro modificador a la vez.
    if (b.mod && (A.isMac ? e.ctrlKey : e.metaKey)) return false;
    return true;
  }

  function onKey(e) {
    if (e.defaultPrevented || e.repeat) return;
    for (const b of BINDINGS) {
      if (match(e, b)) {
        const handled = b.run();
        if (handled) { e.preventDefault(); e.stopPropagation(); }
        return;
      }
    }
  }

  function install() { document.addEventListener('keydown', onKey, true); }

  // ----- Helpers de presentación (vista Ayuda) -----
  function tokenLabel(b) {
    if (b.keyLabel === 'Enter') return A.isMac ? '↵' : 'Enter';
    return b.keyLabel;
  }
  // Devuelve los chips <kbd> del atajo, ya adaptados al sistema.
  function chips(b) {
    const parts = [];
    if (b.mod) parts.push(A.isMac ? '⌘' : 'Ctrl');
    if (b.alt) parts.push(A.isMac ? '⌥' : 'Alt');
    if (b.shift) parts.push(A.isMac ? '⇧' : 'Shift');
    parts.push(tokenLabel(b));
    return parts.map(p => `<kbd class="kbd">${A.esc(p)}</kbd>`).join('<span class="kbd-plus">+</span>');
  }
  // Atajos agrupados por sección, para la tabla de referencia.
  function bySection() {
    const map = new Map();
    for (const b of BINDINGS) {
      if (!map.has(b.section)) map.set(b.section, []);
      map.get(b.section).push(b);
    }
    return Array.from(map, ([section, items]) => ({ section, items }));
  }

  return { install, chips, bySection, BINDINGS };
})();
