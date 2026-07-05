'use strict';

// Tutoriales guiados (onboarding tipo "tour"). Resaltan elementos reales de la UI con
// un spotlight + tooltip secuencial. Adaptado del tour de Bonsai PM: aquí cada tutorial
// además navega a su vista antes de empezar y espera a que el primer elemento exista
// (las vistas se renderizan de forma asíncrona). Skippable con Esc / "Saltar".

window.Tour = (function () {
  const A = window.App;

  // Catálogo de tutoriales. `view` es la vista a la que se navega antes de iniciar.
  // Si el elemento de un paso no existe, el paso se salta (igual que en Bonsai PM).
  const TUTORIALS = [
    {
      id: 'recibir', view: 'entrada',
      title: 'Agregar un pedido', icon: 'ti-arrow-down-circle',
      desc: 'Recibir ropa: cliente, prendas, fecha de entrega y cobro.',
      steps: [
        { sel: '#cust-box', icon: 'ti-user', title: 'Elige al cliente', body: 'Escribe nombre o teléfono y presiona Enter. Si no existe, créalo en el momento con «Crear cliente».' },
        { sel: '.lines', icon: 'ti-shirt', title: 'Captura las prendas', body: 'Elige el servicio (lavado, planchado…), escribe la descripción y el peso o la cantidad. El subtotal se calcula solo.' },
        { sel: '#add-line', icon: 'ti-plus', title: 'Agrega más líneas', body: 'Usa «Agregar línea» para sumar todos los servicios del mismo pedido.' },
        { sel: '#promised', icon: 'ti-calendar', title: 'Fecha de entrega', body: 'Define cuándo estará lista. Los botones Mañana / 2 días / 3 días son atajos rápidos.' },
        { sel: '#pay', icon: 'ti-cash', title: 'Abono o pago', body: 'Registra el anticipo, o usa «Liquidar todo» si paga completo. Elige el método de pago abajo.' },
        { sel: '#save-print', icon: 'ti-printer', title: 'Guardar e imprimir', body: 'Cierra el pedido e imprime el ticket. Atajo: Mod+Enter (⌘/Ctrl + Enter).' },
      ],
    },
    {
      id: 'entregar', view: 'salida',
      title: 'Entregar un pedido', icon: 'ti-arrow-up-circle',
      desc: 'Buscar el pedido, cobrar el saldo y marcarlo entregado.',
      steps: [
        { sel: '#scan-input', icon: 'ti-user-search', title: 'Busca el pedido', body: 'Escanea el QR del ticket, o escribe nombre, teléfono o folio y presiona Enter.' },
        { sel: '#cam-btn', icon: 'ti-camera', title: 'O usa la cámara', body: 'Activa la cámara para leer el QR del ticket directamente.' },
        { sel: '#pend-list', icon: 'ti-list-check', title: 'Pedidos por entregar', body: 'Aquí salen los pendientes. Haz clic en «Abrir» y, en la ventana, usa «Cobrar y entregar» para cobrar el saldo y cerrarlo.' },
      ],
    },
    {
      id: 'cancelar', view: 'ordenes',
      title: 'Cancelar un pedido', icon: 'ti-ban',
      desc: 'Anular un pedido desde su detalle.',
      steps: [
        { sel: '.kanban', icon: 'ti-list-check', title: 'Encuentra el pedido', body: 'En el tablero o con los filtros de arriba localiza el pedido a cancelar.' },
        { sel: '.kcard .open', icon: 'ti-eye', title: 'Abre el detalle', body: 'Pulsa «Ver» en la tarjeta del pedido para abrir su ficha.' },
        { sel: '.kanban', icon: 'ti-ban', title: 'Botón Cancelar', body: 'Dentro de la ventana del pedido aparece el botón «Cancelar» (en rojo). Confírmalo para anularlo; saldrá del tablero.' },
      ],
    },
    {
      id: 'reimprimir', view: 'ordenes',
      title: 'Reimprimir un ticket', icon: 'ti-printer',
      desc: 'Volver a imprimir el ticket o generar el PDF.',
      steps: [
        { sel: '.kanban', icon: 'ti-search', title: 'Encuentra el pedido', body: 'Localiza el pedido en el tablero o usando los filtros / la búsqueda.' },
        { sel: '.kcard .open', icon: 'ti-eye', title: 'Abre el detalle', body: 'Pulsa «Ver» para abrir la ficha del pedido.' },
        { sel: '.kanban', icon: 'ti-printer', title: 'Reimprimir o PDF', body: 'En la ventana del pedido usa «Reimprimir» para mandar el ticket a la miniprinter, o «PDF» para abrirlo en pantalla.' },
      ],
    },
    {
      id: 'mover', view: 'ordenes',
      title: 'Avanzar pedidos en el tablero', icon: 'ti-layout-kanban',
      desc: 'Mover pedidos entre Recibida → En proceso → Lista → Entregada.',
      steps: [
        { sel: '.kanban', icon: 'ti-layout-kanban', title: 'Tablero kanban', body: 'Cada columna es un estado. Arrastra una tarjeta a otra columna para cambiar su estado.' },
        { sel: '.kcard .adv', icon: 'ti-arrow-right', title: 'Avanzar con un clic', body: 'El botón de la tarjeta avanza el pedido al siguiente estado sin arrastrar.' },
      ],
    },
    {
      id: 'corte', view: 'corte',
      title: 'Corte de caja', icon: 'ti-cash',
      desc: 'Abrir el turno, registrar movimientos y cerrar la caja.',
      steps: [
        { sel: '#cc-actions', icon: 'ti-lock-open', title: 'Abrir / cerrar caja', body: 'Desde aquí abres el turno con el fondo inicial y, al final del día, cierras la caja contando el efectivo.' },
        { sel: '#cc-body', icon: 'ti-report-money', title: 'Resumen del turno', body: 'Verás los cobros por método, el efectivo esperado, los movimientos del cajón y comparativas con cortes anteriores.' },
      ],
    },
  ];

  const get = (id) => TUTORIALS.find(t => t.id === id);

  const S = {
    _active: false,
    _i: 0,
    _dom: null,
    _steps: [],

    // ¿El selector apunta a un elemento ya renderizado y con tamaño? Las vistas son
    // async y a veces el contenedor existe vacío (alto ~0) antes de llenarse; en ese
    // caso el spotlight quedaría como una línea de pocos píxeles.
    _ready(sel) {
      const el = document.querySelector(sel);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.height > 12 && r.width > 12;
    },

    // Inicia un tutorial por id: navega a su vista, espera el render y arranca.
    run(id) {
      if (this._active) this._end();
      const tut = get(id);
      if (!tut) return;
      this._steps = tut.steps || [];
      if (tut.view && window.go) window.go(tut.view);
      // Esperamos a que algún paso tenga ya un elemento con tamaño real.
      this._waitForReady(this._steps.map(s => s.sel), 2500, () => {
        const ok = this._steps.some(s => this._ready(s.sel));
        if (!ok) { A.toast('No hay nada que mostrar aquí ahora mismo (¿caja cerrada?).', 'err'); return; }
        this._active = true;
        this._i = 0;
        this._build();
        this._render();
        this._onResize = () => this._position();
        window.addEventListener('resize', this._onResize, true);
        document.addEventListener('keydown', this._onKey, true);
      });
    },

    _waitForReady(selectors, timeoutMs, cb) {
      const start = Date.now();
      const tick = () => {
        if (selectors.some(s => this._ready(s))) return cb();
        if (Date.now() - start > timeoutMs) return cb();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },

    _onKey(e) {
      if (!S._active) return;
      if (e.key === 'Escape') { e.stopPropagation(); S._end(); }
      else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); S.next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); S.prev(); }
    },

    _build() {
      const root = document.createElement('div');
      root.className = 'tour-root';
      root.innerHTML = `
        <div class="tour-block" data-tour-block></div>
        <div class="tour-spotlight" data-tour-spot></div>
        <div class="tour-tip" data-tour-tip>
          <div class="tour-tip-head"><i class="ti" data-tour-icon></i><span data-tour-title></span></div>
          <div class="tour-tip-body" data-tour-body></div>
          <div class="tour-tip-foot">
            <button class="btn btn-ghost btn-mini" data-tour-skip>Saltar</button>
            <div class="tour-dots" data-tour-dots></div>
            <div class="tour-nav">
              <button class="btn btn-mini" data-tour-prev>Atrás</button>
              <button class="btn btn-primary btn-mini" data-tour-next>Siguiente</button>
            </div>
          </div>
        </div>`;
      document.body.appendChild(root);
      this._dom = root;
      root.querySelector('[data-tour-block]').addEventListener('click', () => this._end());
      root.querySelector('[data-tour-skip]').addEventListener('click', () => this._end());
      root.querySelector('[data-tour-prev]').addEventListener('click', () => this.prev());
      root.querySelector('[data-tour-next]').addEventListener('click', () => this.next());
    },

    next() { if (this._i >= this._steps.length - 1) { this._end(); return; } this._i++; this._render(); },
    prev() { if (this._i <= 0) return; this._i--; this._render(); },

    // Elemento del paso actual; salta hacia adelante los que no existen.
    _currentTarget() {
      while (this._i < this._steps.length) {
        const el = document.querySelector(this._steps[this._i].sel);
        if (el) return el;
        this._i++;
      }
      return null;
    },

    _render() {
      const target = this._currentTarget();
      if (!target) { this._end(); return; }
      const step = this._steps[this._i];
      const d = this._dom;
      target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      d.querySelector('[data-tour-icon]').className = `ti ${step.icon || 'ti-bulb'}`;
      d.querySelector('[data-tour-title]').textContent = step.title;
      d.querySelector('[data-tour-body]').textContent = step.body;
      d.querySelector('[data-tour-dots]').innerHTML = this._steps
        .map((_, i) => `<span class="tour-dot ${i === this._i ? 'on' : ''}"></span>`).join('');
      const prevBtn = d.querySelector('[data-tour-prev]');
      prevBtn.style.visibility = this._i === 0 ? 'hidden' : 'visible';
      d.querySelector('[data-tour-next]').textContent =
        this._i === this._steps.length - 1 ? 'Finalizar' : 'Siguiente';
      requestAnimationFrame(() => this._position());
    },

    _position() {
      if (!this._dom) return;
      const target = document.querySelector(this._steps[this._i].sel);
      if (!target) return;
      const r = target.getBoundingClientRect();
      const pad = 6;
      const spot = this._dom.querySelector('[data-tour-spot]');
      const sx = Math.max(0, r.left - pad), sy = Math.max(0, r.top - pad);
      const sw = r.width + pad * 2, sh = r.height + pad * 2;
      spot.style.left = `${sx}px`; spot.style.top = `${sy}px`;
      spot.style.width = `${sw}px`; spot.style.height = `${sh}px`;

      const tip = this._dom.querySelector('[data-tour-tip]');
      const tw = tip.offsetWidth || 320, th = tip.offsetHeight || 160, gap = 14;
      const vw = window.innerWidth, vh = window.innerHeight;
      let top = sy + sh + gap;
      if (top + th > vh - 8) top = Math.max(8, sy - th - gap);
      let left = sx + sw / 2 - tw / 2;
      left = Math.max(8, Math.min(left, vw - tw - 8));
      tip.style.left = `${left}px`; tip.style.top = `${top}px`;
    },

    _end() {
      window.removeEventListener('resize', this._onResize, true);
      document.removeEventListener('keydown', this._onKey, true);
      if (this._dom) { this._dom.remove(); this._dom = null; }
      this._active = false;
    },
  };

  return { run: (id) => S.run(id), list: () => TUTORIALS };
})();
