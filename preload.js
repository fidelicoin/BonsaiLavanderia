'use strict';

// Puente seguro renderer ↔ main para impresión silenciosa en la miniprinter.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bonsai', {
  isElectron: true,
  listPrinters: () => ipcRenderer.invoke('list-printers'),
  // Detecta y crea la cola de la miniprinter térmica USB (pide admin una vez).
  setupThermalPrinter: () => ipcRenderer.invoke('setup-thermal'),
  // Abre una carpeta en el explorador de archivos.
  openFolder: (dir) => ipcRenderer.invoke('open-folder', dir),
  // Selector de carpeta (respaldo).
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  // Reinicia la app (tras importar un respaldo).
  restartApp: () => ipcRenderer.invoke('restart-app'),
  // Descarga el PDF del ticket y lo abre en el visor del sistema.
  openTicketPdf: (orderId) => ipcRenderer.invoke('open-ticket-pdf', orderId),
  // Descarga el PDF del corte de caja y lo abre en el visor del sistema.
  openCortePdf: (sessionId) => ipcRenderer.invoke('open-corte-pdf', sessionId),
  // Impresión térmica ESC/POS cruda (QR nativo, corte). Vía recomendada.
  printEscpos: (ticket, opts) => ipcRenderer.invoke('print-escpos', { ticket, opts: opts || {} }),
  // Ticket del corte de caja (ESC/POS crudo).
  printCorte: (corte, opts) => ipcRenderer.invoke('print-corte', { corte, opts: opts || {} }),
  printEscposTest: (opts) => ipcRenderer.invoke('print-escpos-test', { opts: opts || {} }),
  // Abre el cajón de dinero sin imprimir (ingresos/egresos en efectivo).
  openDrawer: (opts) => ipcRenderer.invoke('open-drawer', { opts: opts || {} }),
  // Alternativa: imprime el HTML del ticket por el driver de Windows, sin diálogo.
  printTicket: (html, opts) => ipcRenderer.invoke('print-ticket', { html, opts: opts || {} }),
});
