import {
  assignLot,
  changePassword,
  completeLot,
  completeLotDetails,
  createAlert,
  createLot,
  createManagedUser,
  clearChat,
  deleteChatMessage,
  deleteUser,
  deleteAlert,
  deleteLot,
  getAlerts,
  getChatMessages,
  getChatUnreadCounts,
  getCurrentUser,
  getHistory,
  getLots,
  getUsers,
  editChatMessage,
  login,
  logout,
  registerUser,
  sendChatMessage,
  updateUserRole,
} from './api.js';
import { renderAlerts, updateAlertLotOptions } from './alerts.js';
import { renderHistory, renderWorkerHistory, showLotsError, updateDashboard } from './dashboard.js';
import { exportLots, filterLots, renderLots } from './lots.js';

const viewRoutes = new Set(['inicio', 'lotes', 'alertas', 'chat', 'historial', 'usuarios', 'perfil']);
let lots = [];
let alerts = [];
let users = [];
let currentUser = null;
let toastTimeout;
let selectedLotId = null;
let chatMessages = [];
let selectedChatFile = null;
let audioRecorder = null;
let audioRecordingStartedAt = 0;
let audioRecordingTimer = null;
let audioRecordingCancelled = false;
let audioRecordingPointerId = null;
let audioRecordingStartX = 0;
let selectedChatFileUrl = null;
let chatRefreshTimer = null;
let chatUnreadTimer = null;
let alertsRefreshTimer = null;
let lotsRefreshTimer = null;
let chatUnreadErrorShown = false;
let chatUnreadByLot = new Map();

const lotModal = document.getElementById('lotModalBackdrop');
const alertModal = document.getElementById('alertModalBackdrop');
const completeModal = document.getElementById('completeModalBackdrop');
const lotDetailsModal = document.getElementById('lotDetailsModalBackdrop');
const deleteLotModal = document.getElementById('deleteLotModalBackdrop');
const managedUserModal = document.getElementById('managedUserModalBackdrop');
const chatEditModal = document.getElementById('chatEditModalBackdrop');
const chatDeleteModal = document.getElementById('chatDeleteModalBackdrop');
const chatClearModal = document.getElementById('chatClearModalBackdrop');
const lotForm = document.getElementById('lotForm');
const alertForm = document.getElementById('alertForm');
const completeForm = document.getElementById('completeForm');
const lotDetailsForm = document.getElementById('lotDetailsForm');
const loginForm = document.getElementById('loginForm');
const registerForm = document.getElementById('registerForm');
const passwordForm = document.getElementById('passwordForm');
const managedUserForm = document.getElementById('managedUserForm');

function localDateValue(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function setModalOpen(modal, open, focusId) {
  modal.hidden = !open;
  modal.classList.toggle('open', open);
  if (open && focusId) document.getElementById(focusId).focus();
}

function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove('show'), 3500);
}

function canManageLots() {
  return ['admin', 'gerente'].includes(currentUser?.role);
}

function canManageAlerts() {
  return ['admin', 'gerente'].includes(currentUser?.role);
}

function refreshLots() {
  renderLots(lots, currentUser, users.filter(user => user.role === 'trabajador'));
  updateDashboard(lots, currentUser, alerts);
  if (currentUser?.role === 'trabajador') renderWorkerHistory(lots);
  updateAlertLotOptions(lots);
  updateChatLotOptions();
}

function setLotDetailLine(element, details) {
  element.classList.add('lot-detail-line');
  element.replaceChildren();
  details.forEach(({ label, value }, index) => {
    if (index) element.append(document.createTextNode(' · '));
    const labelElement = document.createElement('strong');
    labelElement.textContent = `${label}:`;
    const valueElement = document.createElement('span');
    valueElement.textContent = String(value);
    element.append(labelElement, document.createTextNode(' '), valueElement);
  });
}

function openLotDetails(lotId) {
  const lot = lots.find(item => item.id === lotId);
  if (!lot || !['admin', 'gerente', 'trabajador'].includes(currentUser?.role)) return;
  const modal = lotDetailsModal;
  modal.dataset.lotId = String(lot.id);
  document.getElementById('lotDetailsTitle').textContent = `Lote #${lot.code} · ${lot.model || 'Modelo pendiente'}`;
  setLotDetailLine(document.getElementById('lotDetailsMetadata'), [
    { label: 'Estado', value: lot.status === 'En proceso' ? 'En confección' : lot.status },
    { label: 'Cantidad', value: lot.quantity ?? 'Pendiente' },
    { label: 'Fecha de ingreso', value: lot.receivedDate },
  ]);
  const teamNames = (lot.assignedWorkers || []).map(worker => worker.username).join(', ');
  setLotDetailLine(document.getElementById('lotDetailsTeam'), [
    { label: 'Encargado', value: lot.intermediary || 'Sin asignar' },
    ...(teamNames ? [{ label: 'Equipo', value: teamNames }] : []),
  ]);
  const modelField = document.getElementById('adminLotModelField');
  const quantityField = document.getElementById('adminLotQuantityField');
  const detailsMessage = document.getElementById('lotDetailsMessage');
  const saveButton = document.getElementById('saveLotDetails');
  const pending = lot.status === 'Pendiente';
  const modelMissing = !lot.model;
  const quantityMissing = lot.quantity === null;
  const canFillDetails = pending;
  modelField.hidden = !canFillDetails || !modelMissing;
  quantityField.hidden = !canFillDetails || !quantityMissing;
  document.getElementById('adminLotModel').value = '';
  document.getElementById('adminLotQuantity').value = '';
  setLotDetailLine(detailsMessage, [{
    label: pending ? 'Datos pendientes' : 'Avance reportado',
    value: pending
      ? `${[
        modelMissing && 'modelo de prenda',
        quantityMissing && 'cantidad de prendas',
      ].filter(Boolean).join(' y ') || 'ninguno; falta que el trabajador los confirme'}.`
      : `${lot.completedQuantity}/${lot.quantity ?? '—'} prendas.`,
  }]);
  saveButton.hidden = !canFillDetails || (!modelMissing && !quantityMissing);
  document.getElementById('lotDetailsProgress').textContent = lot.status === 'En proceso'
    ? `Progreso registrado: ${lot.completedQuantity}/${lot.quantity ?? '—'} prendas`
    : '';
  const completeButton = document.getElementById('openCompletionFromDetails');
  completeButton.hidden = !['trabajador', 'gerente'].includes(currentUser.role) || lot.status !== 'En proceso';
  const focusId = pending && modelMissing
    ? 'adminLotModel'
    : pending && quantityMissing ? 'adminLotQuantity' : undefined;
  setModalOpen(modal, true, focusId);
}

function openDeleteConfirmation(lotId) {
  const lot = lots.find(item => item.id === lotId);
  if (!lot || !canManageLots()) return;
  const modal = deleteLotModal;
  document.getElementById('deleteLotDescription').textContent =
    `¿Seguro que deseas eliminar el lote #${lot.code} (${lot.model || 'Modelo pendiente'})? Se borrará de la base de datos y no se puede deshacer.`;
  modal.dataset.lotId = String(lot.id);
  setModalOpen(modal, true, 'confirmDeleteLot');
}

async function confirmDeleteLot() {
  const modal = deleteLotModal;
  const lotId = Number(modal.dataset.lotId);
  const button = document.getElementById('confirmDeleteLot');
  if (!lotId) return;
  button.disabled = true;
  try {
    await deleteLot(lotId);
    lots = lots.filter(lot => lot.id !== lotId);
    alerts = alerts.filter(alert => alert.lotId !== lotId);
    refreshLots();
    if (canManageLots()) {
      refreshAlerts();
      await Promise.all([loadHistory(), loadAlerts()]);
    }
    setModalOpen(modal, false);
    showToast('Lote eliminado de la base de datos.');
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

function refreshAlerts() {
  const canManage = canManageAlerts();
  renderAlerts(alerts, lots, '', canManage);
  updateDashboard(lots, currentUser, alerts);
  const pendingCount = alerts.length;
  const link = document.querySelector('[data-route="alertas"]');
  let badge = link.querySelector('.nav-badge');
  if (pendingCount && !badge) {
    badge = document.createElement('span');
    badge.className = 'nav-badge';
    link.append(badge);
  }
  if (badge) {
    badge.textContent = pendingCount ? String(pendingCount) : '';
    badge.hidden = !pendingCount;
  }
}

function setChatUnreadBadge(count) {
  const link = document.querySelector('[data-route="chat"]');
  let badge = link.querySelector('.chat-unread-badge');
  if (count > 0 && !badge) {
    badge = document.createElement('span');
    badge.className = 'nav-badge chat-unread-badge';
    link.append(badge);
  }
  if (badge) {
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.hidden = count < 1;
    badge.setAttribute('aria-label', `${count} ${count === 1 ? 'mensaje sin leer' : 'mensajes sin leer'}`);
    link.setAttribute('aria-label', `Chat${count ? `, ${count} ${count === 1 ? 'mensaje' : 'mensajes'} sin leer` : ''}`);
  }
}

async function refreshChatUnreadCount() {
  if (!currentUser) return;
  try {
    const { total, lots: unreadLots } = await getChatUnreadCounts();
    chatUnreadByLot = new Map(unreadLots.map(lot => [Number(lot.lotId), lot.count]));
    setChatUnreadBadge(total);
    updateChatLotOptions(false);
    chatUnreadErrorShown = false;
  } catch (error) {
    chatUnreadByLot = new Map();
    setChatUnreadBadge(0);
    updateChatLotOptions(false);
    if (!chatUnreadErrorShown) showToast(`No se pudo actualizar el contador del chat: ${error.message}`);
    chatUnreadErrorShown = true;
  }
}

function updateChatLotOptions(refreshMessages = true) {
  const select = document.getElementById('chatLotSelect');
  if (!select) return;
  const previous = select.value;
  const options = ['admin', 'gerente'].includes(currentUser?.role)
    ? [new Option('Todos los lotes', '')]
    : [new Option('Selecciona un lote', '')];
  for (const lot of lots) {
    const unreadCount = chatUnreadByLot.get(Number(lot.id)) || 0;
    const label = `#${lot.code} · ${lot.model || 'Prenda'}${unreadCount ? ` · ${unreadCount} sin leer` : ''}`;
    options.push(new Option(label, String(lot.id)));
  }
  select.replaceChildren(...options);
  if (lots.some(lot => String(lot.id) === previous)) select.value = previous;
  else if (['admin', 'gerente'].includes(currentUser?.role)) select.value = '';
  if (refreshMessages && document.getElementById('view-chat') && !document.getElementById('view-chat').hidden) {
    loadChatMessages();
  }
}

function renderChatMessages(messages, errorMessage = '') {
  const container = document.getElementById('chatMessages');
  container.replaceChildren();
  if (errorMessage || !messages.length) {
    const empty = document.createElement('p');
    empty.className = errorMessage ? 'module-empty module-error' : 'module-empty';
    empty.textContent = errorMessage || 'Aún no hay mensajes en este chat.';
    container.append(empty);
    return;
  }

  for (const message of messages) {
    const item = document.createElement('article');
    item.className = `chat-message${message.userId === currentUser?.id ? ' chat-message--mine' : ''}`;
    const meta = document.createElement('div');
    meta.className = 'chat-message-meta';
    const author = document.createElement('strong');
    author.textContent = message.username;
    const detail = document.createElement('span');
    const date = new Date(String(message.createdAt).replace(' ', 'T'));
    const timestamp = Number.isNaN(date.getTime()) ? String(message.createdAt) : date.toLocaleString('es-EC');
    detail.textContent = `Lote #${message.lotCode} · ${timestamp}`;
    meta.append(author, detail);
    item.append(meta);

    if (message.deletedAt) {
      const deleted = document.createElement('p');
      deleted.className = 'chat-message-text chat-message--deleted';
      deleted.textContent = 'Mensaje eliminado';
      item.append(deleted);
      container.append(item);
      continue;
    }

    if (message.text) {
      const text = document.createElement('p');
      text.className = 'chat-message-text';
      text.textContent = message.text;
      item.append(text);
    }
    if (message.mediaUrl && message.mediaType?.startsWith('image/')) {
      const image = document.createElement('img');
      image.className = 'chat-image';
      image.src = message.mediaUrl;
      image.alt = message.fileName || 'Foto compartida en el chat';
      image.loading = 'lazy';
      image.addEventListener('error', () => {
        const fallback = document.createElement('a');
        fallback.className = 'chat-image-fallback';
        fallback.href = message.mediaUrl;
        fallback.target = '_blank';
        fallback.rel = 'noopener';
        fallback.textContent = `No se pudo mostrar la imagen. Abrir ${message.fileName || 'archivo'}`;
        image.replaceWith(fallback);
      }, { once: true });
      item.append(image);
    } else if (message.mediaUrl && message.mediaType?.startsWith('audio/')) {
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.preload = 'none';
      audio.src = message.mediaUrl;
      item.append(audio);
    }
    const canEdit = currentUser?.role === 'trabajador' && message.userId === currentUser.id;
    const canDelete = ['admin', 'gerente'].includes(currentUser?.role)
      || message.userId === currentUser?.id;
    if (canEdit || canDelete) {
      const actions = document.createElement('div');
      actions.className = 'chat-message-actions';
      if (canEdit) {
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'chat-message-action';
        edit.dataset.editChatMessage = String(message.id);
        edit.textContent = 'Editar';
        actions.append(edit);
      }
      if (canDelete) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'chat-message-action';
        remove.dataset.deleteChatMessage = String(message.id);
        remove.textContent = 'Eliminar';
        actions.append(remove);
      }
      item.append(actions);
    }
    if (message.editedAt) {
      const edited = document.createElement('span');
      edited.className = 'chat-message-edited';
      edited.textContent = 'editado';
      item.append(edited);
    }
    container.append(item);
  }

  container.scrollTop = container.scrollHeight;
}

function openChatEdit(messageId) {
  const message = chatMessages.find(item => item.id === messageId);
  if (!message || message.deletedAt || message.userId !== currentUser?.id) return;
  chatEditModal.dataset.messageId = String(message.id);
  document.getElementById('chatEditText').value = message.text;
  setModalOpen(chatEditModal, true, 'chatEditText');
}

function openChatDelete(messageId) {
  const message = chatMessages.find(item => item.id === messageId);
  if (!message || message.deletedAt) return;
  chatDeleteModal.dataset.messageId = String(message.id);
  setModalOpen(chatDeleteModal, true, 'confirmChatDelete');
}

async function confirmChatDelete() {
  const messageId = Number(chatDeleteModal.dataset.messageId);
  const button = document.getElementById('confirmChatDelete');
  if (!messageId) return;
  button.disabled = true;
  try {
    await deleteChatMessage(messageId);
    setModalOpen(chatDeleteModal, false);
    await loadChatMessages();
    showToast('Mensaje eliminado.');
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

function openChatClear() {
  const lotId = document.getElementById('chatLotSelect').value;
  const lot = lots.find(item => String(item.id) === lotId);
  document.getElementById('chatClearDescription').textContent = lot
    ? `Se eliminarán todos los mensajes del lote #${lot.code}. Cada mensaje quedará marcado como eliminado.`
    : 'Se eliminarán todos los mensajes de todos los lotes. Cada mensaje quedará marcado como eliminado.';
  chatClearModal.dataset.lotId = lotId;
  setModalOpen(chatClearModal, true, 'confirmChatClear');
}

async function confirmChatClear() {
  const button = document.getElementById('confirmChatClear');
  button.disabled = true;
  try {
    const result = await clearChat(chatClearModal.dataset.lotId || null);
    setModalOpen(chatClearModal, false);
    await loadChatMessages();
    showToast(`${result.deletedCount} ${result.deletedCount === 1 ? 'mensaje eliminado.' : 'mensajes eliminados.'}`);
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

async function loadChatMessages() {
  if (!currentUser) return;
  const selectedLotId = document.getElementById('chatLotSelect').value;
  if (!['admin', 'gerente'].includes(currentUser.role) && !selectedLotId) {
    renderChatMessages([]);
    return;
  }
  try {
    chatMessages = await getChatMessages(selectedLotId || null);
    renderChatMessages(chatMessages);
    await refreshChatUnreadCount();
  } catch (error) {
    renderChatMessages([], `No se pudo cargar el chat: ${error.message}`);
  }
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function clearChatAttachment() {
  if (selectedChatFileUrl) {
    URL.revokeObjectURL(selectedChatFileUrl);
    selectedChatFileUrl = null;
  }
  selectedChatFile = null;
  document.getElementById('chatAttachment').value = '';
  document.getElementById('chatAttachmentPreview').hidden = true;
  document.getElementById('chatAttachmentImage').hidden = true;
  document.getElementById('chatAttachmentAudio').hidden = true;
  document.getElementById('chatAttachmentImage').removeAttribute('src');
  document.getElementById('chatAttachmentAudio').removeAttribute('src');
  document.getElementById('chatAttachmentName').textContent = '';
  document.getElementById('chatAttachmentSize').textContent = '';
}

function setChatFile(file) {
  clearChatAttachment();
  selectedChatFile = file || null;
  if (!selectedChatFile) return;

  const preview = document.getElementById('chatAttachmentPreview');
  const image = document.getElementById('chatAttachmentImage');
  const audio = document.getElementById('chatAttachmentAudio');
  selectedChatFileUrl = URL.createObjectURL(selectedChatFile);
  preview.hidden = false;
  document.getElementById('chatAttachmentName').textContent = selectedChatFile.name;
  document.getElementById('chatAttachmentSize').textContent = formatFileSize(selectedChatFile.size);
  if (selectedChatFile.type.startsWith('image/')) {
    image.src = selectedChatFileUrl;
    image.hidden = false;
  } else {
    audio.src = selectedChatFileUrl;
    audio.hidden = false;
  }
}

function updateRecordingStatus() {
  const elapsedSeconds = Math.floor((Date.now() - audioRecordingStartedAt) / 1000);
  const minutes = String(Math.floor(elapsedSeconds / 60)).padStart(2, '0');
  const seconds = String(elapsedSeconds % 60).padStart(2, '0');
  document.getElementById('chatRecordStatus').textContent =
    `Grabando ${minutes}:${seconds} · Arrastra hacia la izquierda para cancelar`;
}

function stopAudioRecording(cancelled = false) {
  const button = document.getElementById('chatRecordAudio');
  if (!audioRecorder || audioRecorder.state !== 'recording') return;
  audioRecordingCancelled = cancelled;
  audioRecorder.stop();
  clearInterval(audioRecordingTimer);
  audioRecordingTimer = null;
  button.classList.remove('chat-record-button--recording', 'chat-record-button--cancel');
  button.querySelector('.chat-record-label').textContent = 'Mantén para grabar';
  document.getElementById('chatRecordStatus').hidden = true;
}

async function startAudioRecording(event) {
  if (audioRecorder?.state === 'recording') return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    showToast('Este dispositivo o navegador no permite grabar audio aquí. Adjunta un archivo de audio.');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioRecorder = new MediaRecorder(stream);
    const chunks = [];
    audioRecordingPointerId = event.pointerId;
    audioRecordingStartX = event.clientX;
    audioRecordingCancelled = false;
    audioRecordingStartedAt = Date.now();
    audioRecorder.addEventListener('dataavailable', event => {
      if (event.data.size) chunks.push(event.data);
    });
    audioRecorder.addEventListener('stop', () => {
      stream.getTracks().forEach(track => track.stop());
      const type = audioRecorder.mimeType?.split(';')[0] || 'audio/webm';
      if (!audioRecordingCancelled) {
        const extension = type.includes('mp4') ? 'mp4' : type.includes('ogg') ? 'ogg' : 'webm';
        setChatFile(new File(chunks, `audio-${Date.now()}.${extension}`, { type }));
      }
      audioRecorder = null;
      audioRecordingPointerId = null;
    }, { once: true });
    audioRecorder.start();
    const button = document.getElementById('chatRecordAudio');
    if (event.pointerId >= 0) button.setPointerCapture?.(event.pointerId);
    button.classList.add('chat-record-button--recording');
    button.querySelector('.chat-record-label').textContent = 'Suelta para enviar';
    document.getElementById('chatRecordStatus').hidden = false;
    updateRecordingStatus();
    audioRecordingTimer = setInterval(updateRecordingStatus, 1000);
  } catch (error) {
    showToast(`No se pudo iniciar la grabación: ${error.message}`);
  }
}

function moveAudioRecording(event) {
  if (!audioRecorder || audioRecorder.state !== 'recording' || event.pointerId !== audioRecordingPointerId) return;
  const cancelled = event.clientX - audioRecordingStartX <= -80;
  document.getElementById('chatRecordAudio').classList.toggle('chat-record-button--cancel', cancelled);
  document.getElementById('chatRecordStatus').textContent = cancelled
    ? 'Suéltalo para cancelar'
    : `Grabando ${document.getElementById('chatRecordStatus').textContent.split(' · ')[0].replace('Grabando ', '')} · Arrastra hacia la izquierda para cancelar`;
}

function finishAudioRecording(event) {
  if (!audioRecorder || event.pointerId !== audioRecordingPointerId) return;
  const cancelled = event.clientX - audioRecordingStartX <= -80;
  stopAudioRecording(cancelled);
}

function showView(route) {
  const allowedRoute = currentUser?.role === 'admin'
    ? viewRoutes.has(route)
    : ['gerente', 'trabajador'].includes(currentUser?.role)
      && ['inicio', 'lotes', 'alertas', 'chat', 'historial', 'perfil'].includes(route);
  const selectedRoute = allowedRoute && viewRoutes.has(route) ? route : 'inicio';
  const selectedView = selectedRoute === 'alertas' ? 'lotes' : selectedRoute;
  clearInterval(chatRefreshTimer);
  for (const view of document.querySelectorAll('[data-view]')) {
    view.hidden = view.dataset.view !== selectedView;
  }
  for (const link of document.querySelectorAll('[data-route]')) {
    const active = link.dataset.route === selectedRoute;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.getElementById('lotListTitle').textContent = ['admin', 'gerente'].includes(currentUser?.role)
    ? 'Todos los lotes'
    : 'Mis lotes asignados';
  document.getElementById('lotListCaption').textContent = ['admin', 'gerente'].includes(currentUser?.role)
    ? 'El color de cada fila corresponde al estado del trabajo'
    : 'Completa los datos pendientes y confirma los lotes terminados';
  document.getElementById('lotPageHeading').hidden = true;
  document.querySelector('#view-chat .panel-caption').textContent = ['admin', 'gerente'].includes(currentUser?.role)
    ? 'Vista global; selecciona un lote para responder'
    : 'Mensajes y archivos del equipo asignado';
  if (selectedRoute === 'alertas') {
    document.getElementById('lotAlertsPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  if (selectedRoute === 'chat') {
    loadChatMessages();
    chatRefreshTimer = setInterval(loadChatMessages, 7000);
  }
}

function renderUsers(containerId = 'userList') {
  const list = document.getElementById(containerId);
  list.replaceChildren();
  if (!users.length) {
    const empty = document.createElement('p');
    empty.className = 'module-empty';
    empty.textContent = 'Todavía no hay cuentas de trabajador ni gerente registradas.';
    list.append(empty);
    return;
  }
  for (const user of users) {
    const item = document.createElement('div');
    item.className = 'user-list-item';
    const name = document.createElement('strong');
    name.textContent = user.username;
    const controls = document.createElement('div');
    controls.className = 'user-list-controls';
    const canManage = ['admin', 'gerente'].includes(currentUser?.role);
    const canChangeRole = canManage && (
      currentUser.role === 'admin'
      || user.role === 'trabajador'
      || user.role === 'gerente'
    );
    const canDelete = currentUser?.role === 'admin'
      || (currentUser?.role === 'gerente' && user.role === 'trabajador');
    if (canChangeRole) {
      const role = document.createElement('select');
      role.className = 'user-role-select';
      role.setAttribute('aria-label', `Rol de ${user.username}`);
      role.dataset.userRole = String(user.id);
      role.add(new Option('Trabajador', 'trabajador'));
      if (currentUser.role === 'admin' || user.role === 'trabajador') {
        role.add(new Option('Gerente', 'gerente'));
      }
      role.value = currentUser.role === 'gerente' && user.role === 'gerente'
        ? 'trabajador'
        : user.role;
      const saveButton = document.createElement('button');
      saveButton.className = 'btn btn-secondary';
      saveButton.type = 'button';
      saveButton.dataset.saveUserRole = String(user.id);
      saveButton.textContent = 'Guardar rol';
      controls.append(role, saveButton);
    } else {
      const roleLabel = document.createElement('span');
      roleLabel.className = 'user-role-label';
      roleLabel.textContent = user.role === 'gerente' ? 'Gerente' : 'Trabajador';
      controls.append(roleLabel);
    }
    if (canDelete) {
      const deleteButton = document.createElement('button');
      deleteButton.className = 'btn btn-danger';
      deleteButton.type = 'button';
      deleteButton.dataset.deleteUser = String(user.id);
      deleteButton.textContent = 'Eliminar';
      controls.append(deleteButton);
    }
    item.append(name, controls);
    list.append(item);
  }
}

function updateWorkerOptions() {
  const workers = users.filter(user => user.role === 'trabajador');
  const leadSelect = document.getElementById('lotPerson');
  const selectedLead = leadSelect.value;
  const leadOptions = [new Option('Selecciona un encargado', '')];
  for (const user of workers) leadOptions.push(new Option(user.username, String(user.id)));
  leadSelect.replaceChildren(...leadOptions);
  if (workers.some(user => String(user.id) === selectedLead)) leadSelect.value = selectedLead;

  const workersList = document.getElementById('lotWorkers');
  const selectedWorkers = new Set([...workersList.querySelectorAll('input:checked')].map(input => input.value));
  workersList.replaceChildren(...workers.map(user => {
    const label = document.createElement('label');
    label.className = 'worker-checkbox-option';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = String(user.id);
    checkbox.checked = selectedWorkers.has(checkbox.value);
    label.append(checkbox, document.createTextNode(user.username));
    return label;
  }));
}

async function loadUsers() {
  try {
    users = await getUsers();
    renderUsers();
    renderUsers('profileUserList');
    updateWorkerOptions();
  } catch (error) {
    showToast(`No se pudieron cargar los usuarios: ${error.message}`);
  }
}

async function loadLots({ preserveOnError = false, notifyOnError = true } = {}) {
  const connectionError = document.getElementById('connectionError');
  try {
    lots = await getLots();
    connectionError.hidden = true;
    refreshLots();
  } catch (error) {
    connectionError.textContent = `${error.message} Comprueba la conexión con la API y MySQL.`;
    connectionError.hidden = false;
    if (!preserveOnError) {
      lots = [];
      showLotsError('No se pudieron cargar los lotes.', currentUser);
      updateAlertLotOptions(lots);
    }
    if (notifyOnError) showToast(error.message);
  }
}

async function loadAlerts() {
  try {
    alerts = await getAlerts();
    refreshAlerts();
  } catch (error) {
    const canManage = canManageAlerts();
    renderAlerts([], lots, `No se pudieron cargar las alertas: ${error.message}`, canManage);
  }
}

async function loadHistory() {
  try {
    renderHistory(await getHistory());
  } catch (error) {
    renderHistory([], `No se pudo cargar el historial: ${error.message}`);
  }
}

function scheduleCountdownRefresh() {
  const now = new Date();
  const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  setTimeout(() => {
    if (currentUser) refreshLots();
    scheduleCountdownRefresh();
  }, nextDay.getTime() - now.getTime());
}

function openLotModal() {
  if (!canManageLots()) return;
  updateWorkerOptions();
  if (!users.some(user => user.role === 'trabajador')) {
    showToast('Crea primero una cuenta de trabajador para asignar el lote.');
    if (currentUser?.role === 'admin') location.hash = '#usuarios';
    return;
  }
  lotForm.reset();
  document.getElementById('lotDate').value = localDateValue();
  setModalOpen(lotModal, true, 'lotDate');
}

function openAlertModal() {
  if (!canManageAlerts()) return;
  updateAlertLotOptions(lots);
  setModalOpen(alertModal, true, 'alertTitle');
}

function showLogin(message = '') {
  clearInterval(chatRefreshTimer);
  chatRefreshTimer = null;
  clearInterval(chatUnreadTimer);
  chatUnreadTimer = null;
  clearInterval(alertsRefreshTimer);
  alertsRefreshTimer = null;
  clearInterval(lotsRefreshTimer);
  lotsRefreshTimer = null;
  chatUnreadByLot = new Map();
  setChatUnreadBadge(0);
  if (audioRecorder?.state === 'recording') audioRecorder.stop();
  currentUser = null;
  document.getElementById('appLayout').hidden = true;
  document.getElementById('loginScreen').hidden = false;
  loginForm.hidden = false;
  registerForm.hidden = true;
  document.getElementById('loginSuccess').hidden = true;
  document.getElementById('registerError').hidden = true;
  const error = document.getElementById('loginError');
  error.textContent = message;
  error.hidden = !message;
  document.getElementById('loginUsername').focus();
}

async function startApplication(user) {
  currentUser = user;
  document.getElementById('loginScreen').hidden = true;
  document.getElementById('appLayout').hidden = false;
  document.getElementById('sessionUsername').textContent = user.username;
  document.getElementById('profileUsername').textContent = user.username;
  document.getElementById('profileRole').textContent = ({
    admin: 'Administrador',
    gerente: 'Gerente',
    trabajador: 'Trabajador',
  })[user.role] || 'Usuario';
  document.getElementById('sessionRole').textContent = ({
    admin: 'Administrador',
    gerente: 'Gerente',
    trabajador: 'Trabajador',
  })[user.role] || 'Usuario';
  for (const element of document.querySelectorAll('[data-admin-only]')) {
    element.hidden = user.role !== 'admin';
  }
  for (const element of document.querySelectorAll('[data-admin-manager]')) {
    element.hidden = !['admin', 'gerente'].includes(user.role);
  }
  for (const element of document.querySelectorAll('[data-manager-only]')) {
    element.hidden = user.role !== 'gerente';
  }
  for (const element of document.querySelectorAll('[data-worker-only]')) {
    element.hidden = !['trabajador', 'gerente'].includes(user.role);
  }
  document.getElementById('profileUsersPanel').hidden = user.role === 'admin';
  document.getElementById('profileUsersTitle').textContent =
    user.role === 'trabajador' ? 'Trabajadores registrados' : 'Equipo de trabajo';
  document.getElementById('profileUsersCaption').textContent =
    user.role === 'trabajador'
      ? 'Consulta los trabajadores registrados. Solo el administrador o gerente puede gestionar cuentas.'
      : 'Puedes crear trabajadores, promoverlos a gerente y eliminar únicamente trabajadores.';
  document.getElementById('workerTotalStat').hidden = user.role === 'gerente';
  showView(location.hash.slice(1) || 'inicio');
  refreshLots();
  clearInterval(chatUnreadTimer);
  await refreshChatUnreadCount();
  chatUnreadTimer = setInterval(refreshChatUnreadCount, 10000);
  clearInterval(lotsRefreshTimer);
  lotsRefreshTimer = setInterval(() => {
    if (!document.hidden) loadLots({ preserveOnError: true, notifyOnError: false });
  }, 15000);
  await Promise.all([
    loadUsers(),
    loadAlerts(),
    ...(['admin', 'gerente'].includes(user.role) ? [loadHistory()] : []),
  ]);
  clearInterval(alertsRefreshTimer);
  alertsRefreshTimer = setInterval(loadAlerts, 15000);
  await loadLots();
}

passwordForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = passwordForm.querySelector('[type="submit"]');
  const error = document.getElementById('passwordError');
  const success = document.getElementById('passwordSuccess');
  error.hidden = true;
  success.hidden = true;

  const newPassword = document.getElementById('newPassword').value;
  if (newPassword !== document.getElementById('confirmNewPassword').value) {
    error.textContent = 'La nueva contraseña y su confirmación no coinciden.';
    error.hidden = false;
    return;
  }

  button.disabled = true;
  try {
    await changePassword({
      currentPassword: document.getElementById('currentPassword').value,
      newPassword,
    });
    passwordForm.reset();
    success.textContent = 'Contraseña actualizada. Se cerraron las demás sesiones de tu cuenta.';
    success.hidden = false;
  } catch (requestError) {
    error.textContent = requestError.message;
    error.hidden = false;
  } finally {
    button.disabled = false;
  }
});

document.getElementById('openLotModal').addEventListener('click', openLotModal);
document.getElementById('openAlertModal').addEventListener('click', openAlertModal);
document.getElementById('logoutButton').addEventListener('click', async () => {
  try {
    await logout();
    showLogin();
  } catch (error) {
    showLogin(`La sesión se cerró en esta pantalla, pero no se pudo confirmar en el servidor: ${error.message}`);
  }
});

for (const button of document.querySelectorAll('[data-close-modal]')) {
  button.addEventListener('click', () => {
    const modal = document.getElementById(button.dataset.closeModal);
    setModalOpen(modal, false);
  });
}

for (const modal of [
  lotModal,
  alertModal,
  completeModal,
  lotDetailsModal,
  deleteLotModal,
  managedUserModal,
  chatEditModal,
  chatDeleteModal,
  chatClearModal,
]) {
  modal.addEventListener('click', event => {
    if (event.target === modal) setModalOpen(modal, false);
  });
}

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    for (const modal of [lotModal, alertModal, completeModal]) setModalOpen(modal, false);
  }
});

window.addEventListener('hashchange', () => {
  if (currentUser) showView(location.hash.slice(1));
});

document.addEventListener('visibilitychange', () => {
  if (!currentUser || document.hidden) return;
  loadLots({ preserveOnError: true, notifyOnError: false });
  loadAlerts();
});

document.getElementById('searchInput').addEventListener('input', filterLots);
document.getElementById('statusFilter').addEventListener('change', filterLots);
document.getElementById('exportBtn').addEventListener('click', () => exportLots(lots));
document.getElementById('pendingLotList').addEventListener('click', event => {
  const button = event.target.closest('[data-open-lot]');
  if (button) openLotDetails(Number(button.dataset.openLot));
});
document.getElementById('chatLotSelect').addEventListener('change', loadChatMessages);
document.getElementById('clearChatButton').addEventListener('click', openChatClear);
document.getElementById('confirmChatDelete').addEventListener('click', confirmChatDelete);
document.getElementById('confirmChatClear').addEventListener('click', confirmChatClear);
document.getElementById('chatMessages').addEventListener('click', event => {
  const editButton = event.target.closest('[data-edit-chat-message]');
  const deleteButton = event.target.closest('[data-delete-chat-message]');
  if (editButton) openChatEdit(Number(editButton.dataset.editChatMessage));
  if (deleteButton) openChatDelete(Number(deleteButton.dataset.deleteChatMessage));
});
document.getElementById('chatEditForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('[type="submit"]');
  button.disabled = true;
  try {
    await editChatMessage(Number(chatEditModal.dataset.messageId), document.getElementById('chatEditText').value);
    setModalOpen(chatEditModal, false);
    await loadChatMessages();
    showToast('Mensaje editado.');
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
});
document.getElementById('chatAttachment').addEventListener('change', event => {
  setChatFile(event.target.files?.[0]);
});
document.getElementById('chatRemoveAttachment').addEventListener('click', clearChatAttachment);
const chatRecordButton = document.getElementById('chatRecordAudio');
chatRecordButton.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  event.preventDefault();
  startAudioRecording(event);
});
chatRecordButton.addEventListener('pointermove', moveAudioRecording);
chatRecordButton.addEventListener('pointerup', finishAudioRecording);
chatRecordButton.addEventListener('pointercancel', event => finishAudioRecording({
  pointerId: event.pointerId,
  clientX: -Infinity,
}));
chatRecordButton.addEventListener('click', event => event.preventDefault());
chatRecordButton.addEventListener('keydown', event => {
  if ((event.key === 'Enter' || event.key === ' ') && !audioRecorder) {
    event.preventDefault();
    startAudioRecording({ pointerId: -1, clientX: 0 });
  }
});
chatRecordButton.addEventListener('keyup', event => {
  if ((event.key === 'Enter' || event.key === ' ') && audioRecorder) {
    event.preventDefault();
    stopAudioRecording(false);
  }
});
document.getElementById('chatForm').addEventListener('submit', async event => {
  event.preventDefault();
  const lotId = document.getElementById('chatLotSelect').value;
  if (!lotId) {
    showToast('Selecciona un lote para enviar el mensaje.');
    return;
  }
  const text = document.getElementById('chatText').value.trim();
  if (!text && !selectedChatFile) {
    showToast('Escribe un mensaje o adjunta una foto o audio.');
    return;
  }
  const button = document.getElementById('chatSendButton');
  button.disabled = true;
  const formData = new FormData();
  formData.append('text', text);
  if (selectedChatFile) formData.append('attachment', selectedChatFile);
  try {
    await sendChatMessage(lotId, formData);
    document.getElementById('chatText').value = '';
    document.getElementById('chatAttachment').value = '';
    clearChatAttachment();
    await loadChatMessages();
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
});
document.getElementById('overviewLotList').addEventListener('click', event => {
  const button = event.target.closest('[data-open-lot]');
  if (button) openLotDetails(Number(button.dataset.openLot));
});
document.getElementById('completedLotList').addEventListener('click', event => {
  const button = event.target.closest('[data-open-lot]');
  if (button) openLotDetails(Number(button.dataset.openLot));
});
document.getElementById('workerPendingList').addEventListener('click', event => {
  const button = event.target.closest('[data-open-lot]');
  if (button) openLotDetails(Number(button.dataset.openLot));
});
document.getElementById('workerProgressList').addEventListener('click', event => {
  const button = event.target.closest('[data-open-lot]');
  if (button) openLotDetails(Number(button.dataset.openLot));
});
document.getElementById('openCompletionFromDetails').addEventListener('click', () => {
  selectedLotId = Number(lotDetailsModal.dataset.lotId);
  const lot = lots.find(item => item.id === selectedLotId);
  if (!lot) return;
  document.getElementById('completeLotDescription').textContent =
    `Lote #${lot.code} · ${lot.model} · Cantidad inicial: ${lot.quantity}`;
  completeForm.reset();
  setModalOpen(lotDetailsModal, false);
  setModalOpen(completeModal, true, 'completedQuantity');
});
document.getElementById('lotTable').addEventListener('click', async event => {
  const deleteButton = event.target.closest('[data-delete-lot]');
  if (deleteButton) {
    openDeleteConfirmation(Number(deleteButton.dataset.deleteLot));
    return;
  }
});
document.getElementById('confirmDeleteLot').addEventListener('click', confirmDeleteLot);
lotDetailsForm.addEventListener('submit', async event => {
  event.preventDefault();
  const lotId = Number(lotDetailsModal.dataset.lotId);
  const details = {};
  const model = document.getElementById('adminLotModel').value.trim();
  const quantity = document.getElementById('adminLotQuantity').value;
  if (model) details.model = model;
  if (quantity) details.quantity = Number(quantity);
  if (!Object.keys(details).length) {
    showToast('Ingresa al menos uno de los datos pendientes.');
    return;
  }
  const button = document.getElementById('saveLotDetails');
  button.disabled = true;
  try {
    const updated = await completeLotDetails(lotId, details);
    lots = lots.map(lot => lot.id === updated.id ? updated : lot);
    refreshLots();
    setModalOpen(lotDetailsModal, false);
    showToast(updated.status === 'En proceso'
      ? 'Datos completados. El lote pasó a En confección.'
      : 'Datos guardados. El lote continúa pendiente de los demás datos.');
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
});

document.getElementById('lotTable').addEventListener('click', async event => {
  const assignButton = event.target.closest('[data-assign-lot]');
  if (assignButton) {
    const row = assignButton.closest('tr');
    const lead = row.querySelector('[data-assignee]');
    const workerSelect = row.querySelector('[data-assigned-workers]');
    if (!lead.value) {
      showToast('Selecciona un encargado para el lote.');
      return;
    }
    assignButton.disabled = true;
    try {
      const updated = await assignLot(assignButton.dataset.assignLot, {
        assignedUserId: Number(lead.value),
        assignedWorkerIds: [...workerSelect.querySelectorAll('input:checked')]
          .map(input => Number(input.value))
          .filter(id => id !== Number(lead.value)),
      });
      lots = lots.map(lot => lot.id === updated.id ? updated : lot);
      refreshLots();
      if (canManageLots()) await loadHistory();
      showToast('Encargado y trabajadores asignados al lote.');
    } catch (error) {
      showToast(error.message);
      assignButton.disabled = false;
    }
    return;
  }

  const finishButton = event.target.closest('[data-complete-lot]');
  if (finishButton) {
    selectedLotId = Number(finishButton.dataset.completeLot);
    const lot = lots.find(item => item.id === selectedLotId);
    document.getElementById('completeLotDescription').textContent =
      `Lote #${lot.code} · ${lot.model} · Cantidad inicial: ${lot.quantity}`;
    completeForm.reset();
    setModalOpen(completeModal, true, 'completedQuantity');
    return;
  }

  const saveButton = event.target.closest('[data-save-lot]');
  if (!saveButton) return;
  const row = saveButton.closest('tr');
  const details = {};
  const model = row.querySelector('[data-lot-model]');
  const quantity = row.querySelector('[data-lot-quantity]');
  if (model?.value.trim()) details.model = model.value.trim();
  if (quantity?.value) details.quantity = Number(quantity.value);
  if (!Object.keys(details).length) {
    showToast('Completa al menos uno de los datos pendientes.');
    return;
  }
  saveButton.disabled = true;
  try {
    const updated = await completeLotDetails(saveButton.dataset.saveLot, details);
    lots = lots.map(lot => lot.id === updated.id ? updated : lot);
    refreshLots();
    if (canManageLots()) await loadHistory();
    showToast(updated.status === 'En proceso'
      ? 'Datos completos. El lote pasó a En confección.'
      : 'Datos pendientes guardados.');
  } catch (error) {
    showToast(error.message);
    saveButton.disabled = false;
  }
});

lotForm.addEventListener('submit', async event => {
  event.preventDefault();
  const saveButton = lotForm.querySelector('[type="submit"]');
  saveButton.disabled = true;
  const lot = {
    receivedDate: document.getElementById('lotDate').value,
    model: document.getElementById('lotModel').value.trim(),
    assignedUserId: Number(document.getElementById('lotPerson').value),
    assignedWorkerIds: [...document.querySelectorAll('#lotWorkers input:checked')]
      .map(input => Number(input.value))
      .filter(id => id !== Number(document.getElementById('lotPerson').value)),
  };
  try {
    lots = [await createLot(lot), ...lots];
    refreshLots();
    await loadHistory();
    setModalOpen(lotModal, false);
    lotForm.reset();
    showToast('Lote guardado correctamente.');
  } catch (error) {
    showToast(error.message);
  } finally {
    saveButton.disabled = false;
  }
});

completeForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = completeForm.querySelector('[type="submit"]');
  button.disabled = true;
  try {
    const updated = await completeLot(selectedLotId, Number(document.getElementById('completedQuantity').value));
    lots = lots.map(lot => lot.id === updated.id ? updated : lot);
    refreshLots();
    if (canManageLots()) await loadHistory();
    setModalOpen(completeModal, false);
    showToast('Lote confirmado como terminado. Ya no se puede modificar.');
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
});

document.getElementById('showRegisterButton').addEventListener('click', () => {
  loginForm.hidden = true;
  registerForm.hidden = false;
  document.getElementById('loginError').hidden = true;
  document.getElementById('loginSuccess').hidden = true;
  document.getElementById('registerError').hidden = true;
  document.getElementById('registerUsername').focus();
});

document.getElementById('showLoginButton').addEventListener('click', () => {
  registerForm.hidden = true;
  loginForm.hidden = false;
  document.getElementById('registerError').hidden = true;
  document.getElementById('loginUsername').focus();
});

registerForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = registerForm.querySelector('[type="submit"]');
  button.disabled = true;
  const errorElement = document.getElementById('registerError');
  errorElement.hidden = true;
  const password = document.getElementById('registerPassword').value;
  const confirmation = document.getElementById('registerPasswordConfirm').value;
  if (password !== confirmation) {
    errorElement.textContent = 'La contraseña y su confirmación no coinciden.';
    errorElement.hidden = false;
    button.disabled = false;
    return;
  }
  try {
    const user = await registerUser({
      username: document.getElementById('registerUsername').value.trim(),
      password,
      confirmPassword: confirmation,
    });

    function updateRegisterPasswordMatch() {
      const password = document.getElementById('registerPassword').value;
      const confirmation = document.getElementById('registerPasswordConfirm').value;
      const status = document.getElementById('registerPasswordMatch');
      status.hidden = !password || !confirmation;
      status.textContent = password === confirmation
        ? 'Las contraseñas coinciden.'
        : 'Las contraseñas no coinciden.';
      status.classList.toggle('form-error', password !== confirmation);
      status.classList.toggle('form-success', password === confirmation);
    }

    document.getElementById('registerPassword').addEventListener('input', updateRegisterPasswordMatch);
    document.getElementById('registerPasswordConfirm').addEventListener('input', updateRegisterPasswordMatch);
    registerForm.reset();
    registerForm.hidden = true;
    loginForm.hidden = false;
    document.getElementById('loginUsername').value = user.username;
    document.getElementById('loginPassword').value = '';
    document.getElementById('loginError').hidden = true;
    const success = document.getElementById('loginSuccess');
    success.textContent = 'Cuenta de trabajador creada. Ahora inicia sesión con tu contraseña.';
    success.hidden = false;
    document.getElementById('loginPassword').focus();
  } catch (error) {
    errorElement.textContent = error.message;
    errorElement.hidden = false;
  } finally {
    button.disabled = false;
  }
});

async function handleUserListAction(event) {
  const deleteButton = event.target.closest('[data-delete-user]');
  if (deleteButton) {
    const user = users.find(item => String(item.id) === deleteButton.dataset.deleteUser);
    if (!user || !window.confirm(
      `¿Eliminar la cuenta "${user.username}"? También se borrarán sus sesiones, asignaciones y mensajes de chat; los lotes quedarán sin ese trabajador. Esta acción no se puede deshacer.`,
    )) return;
    deleteButton.disabled = true;
    try {
      await deleteUser(user.id);
      users = users.filter(item => item.id !== user.id);
      renderUsers();
      renderUsers('profileUserList');
      updateWorkerOptions();
      await loadLots();
      showToast('Usuario eliminado.');
    } catch (error) {
      showToast(error.message);
      deleteButton.disabled = false;
    }
    return;
  }

  const saveButton = event.target.closest('[data-save-user-role]');
  if (!saveButton) return;
  const userId = Number(saveButton.dataset.saveUserRole);
  const role = event.currentTarget.querySelector(`[data-user-role="${userId}"]`).value;
  saveButton.disabled = true;
  try {
    await updateUserRole(userId, role);
    users = users.map(user => user.id === userId ? { ...user, role } : user);
    renderUsers();
    renderUsers('profileUserList');
    updateWorkerOptions();
    showToast('Rol actualizado.');
  } catch (error) {
    showToast(error.message);
    saveButton.disabled = false;
  }
}

document.getElementById('userList').addEventListener('click', handleUserListAction);
document.getElementById('profileUserList').addEventListener('click', handleUserListAction);

document.getElementById('openManagedUserModal').addEventListener('click', () => {
  managedUserForm.reset();
  setModalOpen(managedUserModal, true, 'managedUserUsername');
});

function updateManagedUserPasswordMatch() {
  const password = document.getElementById('managedUserPassword').value;
  const confirmation = document.getElementById('managedUserPasswordConfirm').value;
  const status = document.getElementById('managedUserPasswordMatch');
  status.hidden = !password || !confirmation;
  status.textContent = password === confirmation ? 'Las contraseñas coinciden.' : 'Las contraseñas no coinciden.';
  status.classList.toggle('form-error', password !== confirmation);
  status.classList.toggle('form-success', password === confirmation);
}

document.getElementById('managedUserPassword').addEventListener('input', updateManagedUserPasswordMatch);
document.getElementById('managedUserPasswordConfirm').addEventListener('input', updateManagedUserPasswordMatch);
managedUserForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('[type="submit"]');
  const password = document.getElementById('managedUserPassword').value;
  const confirmPassword = document.getElementById('managedUserPasswordConfirm').value;
  if (password !== confirmPassword) {
    showToast('La contraseña y su confirmación no coinciden.');
    return;
  }
  button.disabled = true;
  try {
    const user = await createManagedUser({
      username: document.getElementById('managedUserUsername').value.trim(),
      password,
      confirmPassword,
    });
    users = [...users, user].sort((a, b) => a.username.localeCompare(b.username));
    renderUsers();
    renderUsers('profileUserList');
    updateWorkerOptions();
    setModalOpen(managedUserModal, false);
    showToast('Trabajador creado.');
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
});

alertForm.addEventListener('submit', async event => {
  event.preventDefault();
  const saveButton = alertForm.querySelector('[type="submit"]');
  saveButton.disabled = true;
  const lotId = document.getElementById('alertLot').value;
  const alert = {
    title: document.getElementById('alertTitle').value.trim(),
    description: document.getElementById('alertDescription').value.trim(),
    lotId: lotId ? Number(lotId) : null,
  };
  try {
    alerts = [await createAlert(alert), ...alerts];
    refreshAlerts();
    if (canManageLots()) await loadHistory();
    setModalOpen(alertModal, false);
    alertForm.reset();
    showToast('Alerta guardada correctamente.');
  } catch (error) {
    showToast(error.message);
  } finally {
    saveButton.disabled = false;
  }
});

document.getElementById('alertList').addEventListener('click', async event => {
  const deleteButton = event.target.closest('[data-alert-delete]');
  if (deleteButton) {
    const alert = alerts.find(item => String(item.id) === deleteButton.dataset.alertDelete);
    if (!alert || !window.confirm(`¿Eliminar la alerta "${alert.title}"? Esta acción no se puede deshacer.`)) return;
    deleteButton.disabled = true;
    try {
      await deleteAlert(alert.id);
      alerts = alerts.filter(item => item.id !== alert.id);
      refreshAlerts();
      if (canManageLots()) await loadHistory();
      showToast('Alerta eliminada.');
    } catch (error) {
      showToast(error.message);
      deleteButton.disabled = false;
    }
    return;
  }

});

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = loginForm.querySelector('[type="submit"]');
  button.disabled = true;
  document.getElementById('loginError').hidden = true;
  document.getElementById('loginSuccess').hidden = true;
  try {
    const user = await login({
      username: document.getElementById('loginUsername').value.trim(),
      password: document.getElementById('loginPassword').value,
    });
    loginForm.reset();
    await startApplication(user);
  } catch (error) {
    const errorMessage = document.getElementById('loginError');
    errorMessage.textContent = error.message;
    errorMessage.hidden = false;
  } finally {
    button.disabled = false;
  }
});

renderHistory([]);
getCurrentUser()
  .then(startApplication)
  .catch(() => showLogin());
scheduleCountdownRefresh();
