function createAlertCard(alert, lots, canManage) {
  const card = document.createElement('article');
  card.className = 'alert-card';

  const marker = document.createElement('span');
  marker.className = 'alert-priority alert-priority--high';
  marker.setAttribute('aria-hidden', 'true');

  const body = document.createElement('div');
  body.className = 'alert-card-body';
  const heading = document.createElement('div');
  heading.className = 'alert-card-heading';
  const title = document.createElement('h3');
  title.textContent = alert.title;
  heading.append(title);

  const description = document.createElement('p');
  description.className = 'alert-description';
  description.textContent = alert.description || 'Sin descripción adicional.';
  const metadata = document.createElement('div');
  metadata.className = 'alert-metadata';
  if (alert.lotId) {
    const lot = lots.find(item => item.id === alert.lotId);
    const lotCode = alert.lotCode || lot?.code || alert.lotId;
    const lotModel = alert.lotModel || lot?.model;
    const associatedLot = document.createElement('span');
    associatedLot.textContent = `Lote #${lotCode}${lotModel ? ` · ${lotModel}` : ''}`;
    metadata.append(associatedLot);
  } else {
    const general = document.createElement('span');
    general.textContent = 'Alerta general';
    metadata.append(general);
  }
  body.append(heading, description, metadata);
  card.append(marker, body);

  if (canManage) {
    const deleteButton = document.createElement('button');
    deleteButton.className = 'btn btn-danger alert-delete';
    deleteButton.type = 'button';
    deleteButton.dataset.alertDelete = String(alert.id);
    deleteButton.textContent = 'Eliminar';
    deleteButton.setAttribute('aria-label', `Eliminar alerta: ${alert.title}`);
    card.append(deleteButton);
  }
  return card;
}

export function renderAlerts(alerts, lots, errorMessage = '', canManage = false) {
  const alertList = document.getElementById('alertList');
  alertList.replaceChildren();
  if (errorMessage) {
    const error = document.createElement('p');
    error.className = 'module-empty module-error';
    error.textContent = errorMessage;
    alertList.append(error);
    return;
  }

  if (!alerts.length) {
    const empty = document.createElement('p');
    empty.className = 'module-empty';
    empty.textContent = 'Todavía no hay alertas.';
    alertList.append(empty);
    return;
  }
  alertList.append(...alerts.map(alert => createAlertCard(alert, lots, canManage)));
}

export function updateAlertLotOptions(lots) {
  const select = document.getElementById('alertLot');
  const selectedId = select.value;
  const options = [new Option('Sin lote asociado', '')];
  for (const lot of lots) {
    options.push(new Option(`#${lot.code} · ${lot.model || 'Prenda'}`, String(lot.id)));
  }
  select.replaceChildren(...options);
  if (lots.some(lot => String(lot.id) === selectedId)) select.value = selectedId;
}
