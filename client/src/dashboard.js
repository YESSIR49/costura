import { renderLots, renderOverviewLots } from './lots.js';

function renderCompletedLots(lots, user) {
  const list = document.getElementById('completedLotList');
  const completed = lots.filter(lot => lot.status === 'Terminado');
  document.getElementById('completedCount').textContent = String(completed.length);
  list.replaceChildren();
  if (!completed.length) {
    const empty = document.createElement('span');
    empty.className = 'completed-empty';
    empty.textContent = 'Sin lotes terminados';
    list.append(empty);
    return;
  }

  for (const lot of completed) {
    const item = document.createElement(['trabajador', 'gerente', 'admin'].includes(user?.role) ? 'button' : 'div');
    item.className = 'completed-lot';
    if (['admin', 'gerente', 'trabajador'].includes(user?.role)) {
      item.type = 'button';
      item.dataset.openLot = String(lot.id);
      item.setAttribute('aria-label', `Abrir lote terminado ${lot.code}`);
    }
    const label = document.createElement('div');
    label.className = 'completed-lot-label';
    const name = document.createElement('strong');
    name.textContent = `#${lot.code} · ${lot.model || 'Prenda'}`;
    const count = document.createElement('span');
    count.textContent = `${lot.completedQuantity}/${lot.quantity ?? '—'}`;
    label.append(name, count);
    const track = document.createElement('div');
    track.className = 'completion-track';
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', `Lote #${lot.code}: ${count.textContent} prendas`);
    const bar = document.createElement('span');
    const percent = lot.quantity > 0
      ? Math.min(100, (lot.completedQuantity / lot.quantity) * 100)
      : 0;
    bar.style.width = `${percent}%`;
    track.append(bar);
    item.append(label, track);
    list.append(item);
  }
}

function renderWorkerLotList(targetId, lots, emptyMessage, summary) {
  const list = document.getElementById(targetId);
  list.replaceChildren();
  if (!lots.length) {
    const empty = document.createElement('span');
    empty.className = 'worker-summary-empty';
    empty.textContent = emptyMessage;
    list.append(empty);
    return;
  }
  for (const lot of lots) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'worker-summary-item';
    item.dataset.openLot = String(lot.id);
    item.textContent = summary(lot);
    item.setAttribute('aria-label', `Abrir lote ${lot.code}: ${item.textContent}`);
    list.append(item);
  }
}

function renderPendingLots(lots, user) {
  const list = document.getElementById('pendingLotList');
  list.replaceChildren();
  if (user?.role !== 'admin') return;

  const pending = lots.filter(lot => lot.status === 'Pendiente');
  if (!pending.length) {
    const empty = document.createElement('span');
    empty.className = 'pending-lot-empty';
    empty.textContent = 'Sin lotes pendientes';
    list.append(empty);
    return;
  }

  for (const lot of pending) {
    const missing = [
      !lot.model && 'modelo',
      lot.quantity === null && 'cantidad',
    ].filter(Boolean);
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'pending-lot-item';
    item.dataset.openLot = String(lot.id);
    item.textContent = `#${lot.code} · ${missing.length ? `Falta ${missing.join(' y ')}` : 'Revisar datos'}`;
    item.setAttribute('aria-label', `Abrir lote pendiente ${lot.code}; ${missing.length ? `falta ${missing.join(' y ')}` : 'revisar datos'}`);
    list.append(item);
  }
}

export function updateDashboard(lots, user, alerts = []) {
  const isWorker = ['trabajador', 'gerente'].includes(user?.role);
  document.getElementById('view-inicio').classList.toggle('worker-dashboard', isWorker);
  document.getElementById('overviewPanelHead').hidden = isWorker;
  renderOverviewLots(lots, user);
  document.getElementById('totalCount').textContent = lots.length;
  document.getElementById('workerTotalCount').textContent = String(lots.length);
  document.getElementById('workerTotalLabel').textContent = user?.role === 'gerente' ? 'Lotes' : 'Lotes asignados';
  document.getElementById('pendingCount').textContent = lots.filter(lot => lot.status === 'Pendiente').length;
  renderPendingLots(lots, user);
  const pendingLots = lots.filter(lot => lot.status === 'Pendiente');
  const inProgressLots = lots.filter(lot => lot.status === 'En proceso');
  renderWorkerLotList(
    'workerPendingList',
    pendingLots,
    'Sin lotes pendientes',
    lot => {
      const missing = [
        !lot.model && 'modelo',
        lot.quantity === null && 'cantidad',
      ].filter(Boolean);
      return `#${lot.code} · ${missing.length ? `Completar ${missing.join(' y ')}` : 'Revisar datos'}`;
    },
  );
  renderWorkerLotList(
    'workerProgressList',
    inProgressLots,
    'Sin lotes en confección',
    lot => `#${lot.code} · ${lot.completedQuantity}/${lot.quantity ?? '—'} prendas`,
  );
  document.getElementById('progressCount').textContent = inProgressLots.length;
  renderCompletedLots(lots, user);
}

export function renderHistory(entries, errorMessage = '') {
  const historyList = document.getElementById('historyList');
  historyList.replaceChildren();
  if (errorMessage || !entries.length) {
    const message = document.createElement('p');
    message.className = 'history-empty';
    message.textContent = errorMessage || 'Todavía no hay movimientos registrados.';
    historyList.append(message);
    return;
  }

  for (const entry of entries) {
    const item = document.createElement('div');
    item.className = 'history-entry';
    const description = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `${entry.action} · Lote #${entry.lotCode}`;
    const details = document.createElement('p');
    details.textContent = entry.details;
    description.append(title, details);
    const date = document.createElement('time');
    const timestamp = new Date(String(entry.createdAt).replace(' ', 'T'));
    date.textContent = Number.isNaN(timestamp.getTime())
      ? String(entry.createdAt)
      : timestamp.toLocaleString('es-EC');
    item.append(description, date);
    historyList.append(item);
  }
}

export function renderWorkerHistory(lots) {
  const historyList = document.getElementById('historyList');
  historyList.replaceChildren();
  const completedLots = lots.filter(lot => ['Terminado', 'Entregado'].includes(lot.status));
  const visibleLots = completedLots.length
    ? completedLots
    : lots.filter(lot => lot.status === 'En proceso');
  if (!visibleLots.length) {
    const message = document.createElement('p');
    message.className = 'history-empty';
    message.textContent = 'No hay lotes terminados ni lotes en confección asignados.';
    historyList.append(message);
    return;
  }

  for (const lot of visibleLots) {
    const item = document.createElement('div');
    item.className = 'history-entry';
    const description = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `Lote #${lot.code} · ${lot.model || 'Prenda'}`;
    const details = document.createElement('p');
    const status = lot.status === 'En proceso' ? 'En confección' : lot.status;
    details.textContent = `${status} · ${lot.completedQuantity}/${lot.quantity ?? '—'} prendas`;
    description.append(title, details);
    item.append(description);
    historyList.append(item);
  }
}

export function showLotsError(message, user) {
  renderLots([], user);
  updateDashboard([], user, []);
  if (user?.role === 'trabajador') renderWorkerHistory([]);
  document.getElementById('emptyState').textContent = message;
  document.getElementById('emptyState').style.display = 'block';
}
