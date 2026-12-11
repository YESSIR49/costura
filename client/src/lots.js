import { daysUntil, formatDate, getLotCountdown } from './dates.js';

const statusClasses = {
  Pendiente: 'pending',
  'En proceso': 'progress',
  Terminado: 'done',
  Entregado: 'delivered',
};

const rowClasses = {
  Pendiente: 'lot-row--pending',
  'En proceso': 'lot-row--progress',
  Terminado: 'lot-row--done',
  Entregado: 'lot-row--delivered',
};

function createCountdown(lot, compact = false) {
  const { daysRemaining, daysElapsed, progress } = getLotCountdown(lot);
  const wrapper = document.createElement('div');
  wrapper.className = `countdown${compact ? ' countdown--compact' : ''}`;
  wrapper.setAttribute('role', 'img');
  wrapper.setAttribute('aria-label', daysRemaining < 0
    ? `Plazo vencido hace ${Math.abs(daysRemaining)} días`
    : `${daysElapsed} de 8 días transcurridos; quedan ${daysRemaining} días`);

  const ring = document.createElement('span');
  const isActive = lot.status !== 'Terminado' && lot.status !== 'Entregado';
  ring.className = `countdown-ring${isActive && daysRemaining <= 2 ? ' countdown-ring--urgent' : ''}`;
  ring.style.setProperty('--countdown-angle', `${progress * 360}deg`);
  ring.style.setProperty('--countdown-progress', String(progress));
  ring.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.className = 'countdown-days';
  label.textContent = daysRemaining < 0 ? '0' : String(daysRemaining);
  const unit = document.createElement('span');
  unit.className = 'countdown-unit';
  unit.textContent = 'días';
  ring.append(label, unit);
  wrapper.append(ring);

  if (!compact) {
    const caption = document.createElement('span');
    caption.className = `countdown-caption${isActive && daysRemaining <= 2 ? ' countdown-caption--urgent' : ''}`;
    caption.textContent = daysRemaining < 0 ? `Vencido ${Math.abs(daysRemaining)} d` : `${daysElapsed}/8 días`;
    wrapper.append(caption);
  }
  return wrapper;
}

function createCell(content) {
  const cell = document.createElement('td');
  cell.textContent = content;
  return cell;
}

function createLotRow(lot, user, users) {
  const row = document.createElement('tr');
  row.dataset.lotId = String(lot.id);
  row.className = `lot-row ${rowClasses[lot.status] || ''}`;
  row.dataset.status = lot.status;

  const lotCell = document.createElement('td');
  const code = document.createElement('div');
  code.className = 'lot-id';
  code.textContent = `#${lot.code}`;
  const model = document.createElement('div');
  model.className = 'lot-model';
  model.textContent = lot.model || 'Modelo pendiente';
  const quantity = document.createElement('div');
  quantity.className = 'lot-person';
  quantity.textContent = lot.quantity === null ? 'Cantidad pendiente' : `${lot.quantity} unidades`;
  lotCell.append(code, model, quantity);

  const statusCell = document.createElement('td');
  const status = document.createElement('span');
  status.className = `status ${statusClasses[lot.status] || ''}`;
  status.textContent = lot.status === 'En proceso' ? 'En confección' : lot.status;
  statusCell.append(status);

  const statusCount = createCell(formatDate(lot.dueDate));
  const countdownCell = document.createElement('td');
  if (lot.status === 'Terminado' || lot.status === 'Entregado') {
    countdownCell.textContent = lot.status;
  } else {
    countdownCell.append(createCountdown(lot));
  }
  const actionCell = document.createElement('td');
  const assignmentCell = document.createElement('td');
  const team = document.createElement('div');
  team.className = 'lot-team';
  const lead = document.createElement('strong');
  lead.textContent = lot.intermediary || 'Sin encargado';
  team.append(lead);
  const teamMembers = (lot.assignedWorkers || [])
    .filter(worker => worker.id !== lot.assignedUserId)
    .map(worker => worker.username);
  if (teamMembers.length) {
    const memberNames = document.createElement('small');
    memberNames.textContent = `Trabajadores: ${teamMembers.join(', ')}`;
    team.append(memberNames);
  }
  assignmentCell.append(team);
  if (user?.role === 'admin') {
    const assignment = document.createElement('div');
    assignment.className = 'lot-inline-editor';
    const leadSelect = document.createElement('select');
    leadSelect.className = 'search';
    leadSelect.dataset.assignee = '';
    leadSelect.append(new Option('Selecciona encargado', ''));
    for (const worker of users) {
      leadSelect.append(new Option(worker.username, String(worker.id)));
    }
    leadSelect.value = lot.assignedUserId ? String(lot.assignedUserId) : '';
    const workersSelect = document.createElement('div');
    workersSelect.className = 'worker-checkbox-list worker-checkbox-list--compact';
    workersSelect.dataset.assignedWorkers = '';
    workersSelect.setAttribute('aria-label', `Trabajadores para el lote ${lot.code}`);
    for (const worker of users) {
      const label = document.createElement('label');
      label.className = 'worker-checkbox-option';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = String(worker.id);
      input.checked = worker.id !== lot.assignedUserId
        && (lot.assignedWorkerIds || []).includes(worker.id);
      label.append(input, document.createTextNode(worker.username));
      workersSelect.append(label);
    }
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn btn-secondary lot-save-details';
    save.dataset.assignLot = String(lot.id);
    save.textContent = 'Asignar';
    save.disabled = lot.status === 'Terminado' || lot.status === 'Entregado' || !users.length;
    assignment.append(leadSelect, workersSelect, save);
    actionCell.append(assignment);
  } else if (['trabajador', 'gerente'].includes(user?.role) && lot.status === 'Pendiente') {
    const editor = document.createElement('div');
    editor.className = 'lot-inline-editor';
    if (!lot.model) {
      const modelInput = document.createElement('input');
      modelInput.className = 'search';
      modelInput.dataset.lotModel = '';
      modelInput.maxLength = 120;
      modelInput.placeholder = 'Modelo';
      modelInput.setAttribute('aria-label', `Modelo para lote ${lot.code}`);
      editor.append(modelInput);
    }
    if (lot.quantity === null) {
      const quantityInput = document.createElement('input');
      quantityInput.className = 'search';
      quantityInput.dataset.lotQuantity = '';
      quantityInput.type = 'number';
      quantityInput.min = '1';
      quantityInput.max = '1000000';
      quantityInput.step = '1';
      quantityInput.placeholder = 'Cantidad';
      quantityInput.setAttribute('aria-label', `Cantidad para lote ${lot.code}`);
      editor.append(quantityInput);
    }
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn btn-secondary lot-save-details';
    save.dataset.saveLot = String(lot.id);
    save.textContent = 'Guardar';
    editor.append(save);
    actionCell.append(editor);
  } else if (['trabajador', 'gerente'].includes(user?.role) && lot.status === 'En proceso') {
    const finish = document.createElement('button');
    finish.type = 'button';
    finish.className = 'btn btn-secondary lot-finish';
    finish.dataset.completeLot = String(lot.id);
    finish.textContent = 'Terminar';
    actionCell.append(finish);
  } else {
    actionCell.textContent = '—';
  }
  if (['admin', 'gerente'].includes(user?.role)) {
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'btn btn-danger lot-delete';
    deleteButton.dataset.deleteLot = String(lot.id);
    deleteButton.textContent = 'Eliminar';
    actionCell.append(deleteButton);
  }

  row.append(
    lotCell,
    assignmentCell,
    statusCount,
    statusCell,
    countdownCell,
    actionCell,
  );
  return row;
}

function createOverviewItem(lot, user) {
  const item = document.createElement('button');
  item.className = `overview-lot lot-row--${statusClasses[lot.status] || 'pending'}`;
  item.type = 'button';
  item.dataset.openLot = String(lot.id);
  item.setAttribute('aria-label', `Abrir lote ${lot.code}, estado ${lot.status}`);
  const details = document.createElement('span');
  details.className = 'overview-lot-details';
  const code = document.createElement('strong');
  code.textContent = `#${lot.code} · ${lot.model || 'Modelo pendiente'}`;
  const intermediary = document.createElement('small');
  intermediary.textContent = `${lot.intermediary || 'Sin encargado'} · ${lot.quantity ?? 'Cantidad pendiente'} unidades`;
  details.append(code, intermediary);
  const missing = document.createElement('small');
  missing.className = 'overview-lot-missing';
  if (user?.role === 'admin' && lot.status === 'Pendiente') {
    const missingFields = [];
    if (!lot.model) missingFields.push('modelo');
    if (lot.quantity === null) missingFields.push('cantidad');
    missing.textContent = missingFields.length
      ? `Falta completar: ${missingFields.join(' y ')}`
      : 'Datos completos; pendiente de revisión';
  } else if (user?.role === 'admin' && lot.status === 'En proceso') {
    missing.textContent = `En confección · ${lot.completedQuantity}/${lot.quantity ?? '—'} prendas registradas`;
  }
  if (missing.textContent) details.append(missing);
  item.append(details);
  if (lot.status !== 'Terminado' && lot.status !== 'Entregado') {
    item.append(createCountdown(lot, true));
  }
  return item;
}

export function renderLots(lots, user, users = []) {
  const table = document.getElementById('lotTable');
  const emptyState = document.getElementById('emptyState');
  table.replaceChildren(...lots.map(lot => createLotRow(lot, user, users)));
  emptyState.textContent = lots.length
    ? 'No se encontraron lotes con esos criterios.'
    : 'Todavía no hay lotes registrados.';
  filterLots();
}

export function renderOverviewLots(lots, user) {
  const overview = document.getElementById('overviewLotList');
  overview.replaceChildren();
  if (!lots.length) {
    const empty = document.createElement('p');
    empty.className = 'module-empty';
    empty.textContent = 'Todavía no hay lotes registrados.';
    overview.append(empty);
    return;
  }
  overview.append(...lots.slice(0, 5).map(lot => createOverviewItem(lot, user)));
}

export function filterLots() {
  const query = document.getElementById('searchInput').value.toLocaleLowerCase('es');
  const selectedStatus = document.getElementById('statusFilter').value;
  const rows = [...document.querySelectorAll('#lotTable tr')];
  let visibleCount = 0;

  for (const row of rows) {
    const matches = row.textContent.toLocaleLowerCase('es').includes(query)
      && (!selectedStatus || row.dataset.status === selectedStatus);
    row.hidden = !matches;
    if (matches) visibleCount += 1;
  }

  document.getElementById('emptyState').style.display = visibleCount ? 'none' : 'block';
}

export function exportLots(lots) {
  const rows = [
    ['Lote', 'Prenda', 'Cantidad', 'Intermediario', 'Fecha límite', 'Estado', 'Días restantes'],
    ...lots.map(lot => [
      `#${lot.code}`,
      lot.model,
      lot.quantity,
      lot.intermediary,
      formatDate(lot.dueDate),
      lot.status,
      Math.max(0, daysUntil(lot.dueDate)),
    ]),
  ];
  const csv = rows
    .map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(','))
    .join('\r\n');
  const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'lotes-costura.csv';
  link.click();
  URL.revokeObjectURL(url);
}
