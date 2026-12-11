const apiUrl = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');

async function request(path, options) {
  let response;
  try {
    response = await fetch(`${apiUrl}${path}`, {
      headers: options?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      ...options,
    });
  } catch {
    throw new Error('No se pudo contactar con la API. Comprueba que el servidor esté iniciado.');
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error('El servidor devolvió una respuesta no válida.');
  }
  if (!response.ok) {
    throw new Error(result.error || `La solicitud falló (${response.status}).`);
  }
  return result;
}

export function login(credentials) {
  return request('/auth/login', { method: 'POST', body: JSON.stringify(credentials) });
}

export function changePassword(credentials) {
  return request('/auth/password', { method: 'POST', body: JSON.stringify(credentials) });
}

export function logout() {
  return request('/auth/logout', { method: 'POST' });
}

export function getCurrentUser() {
  return request('/auth/me');
}

export function getLots() {
  return request('/lots');
}

export function getUsers() {
  return request('/users');
}

export function registerUser(user) {
  return request('/auth/register', { method: 'POST', body: JSON.stringify(user) });
}

export function createManagedUser(user) {
  return request('/users', { method: 'POST', body: JSON.stringify(user) });
}

export function updateUserRole(id, role) {
  return request(`/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) });
}

export function deleteUser(id) {
  return request(`/users/${id}`, { method: 'DELETE' });
}

export function completeLotDetails(id, details) {
  return request(`/lots/${id}/details`, { method: 'PATCH', body: JSON.stringify(details) });
}

export function completeLot(id, completedQuantity) {
  return request(`/lots/${id}/complete`, {
    method: 'POST',
    body: JSON.stringify({ completedQuantity }),
  });
}

export function assignLot(id, assignment) {
  return request(`/lots/${id}/assignee`, {
    method: 'PATCH',
    body: JSON.stringify(assignment),
  });
}

export function deleteLot(id) {
  return request(`/lots/${id}`, { method: 'DELETE' });
}

export function createLot(lot) {
  return request('/lots', {
    method: 'POST',
    body: JSON.stringify(lot),
  });
}

export function getAlerts() {
  return request('/alerts');
}

export function getChatMessages(lotId = null) {
  const query = lotId ? `?lotId=${encodeURIComponent(lotId)}` : '';
  return request(`/chat${query}`);
}

export function getChatUnreadCounts() {
  return request('/chat/unread');
}

export function sendChatMessage(lotId, formData) {
  return request(`/chat/${encodeURIComponent(lotId)}/messages`, {
    method: 'POST',
    body: formData,
  });
}

export function editChatMessage(id, text) {
  return request(`/chat/messages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ text }),
  });
}

export function deleteChatMessage(id) {
  return request(`/chat/messages/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function clearChat(lotId = null) {
  const path = lotId ? `/chat/${encodeURIComponent(lotId)}/messages` : '/chat/messages';
  return request(path, { method: 'DELETE' });
}

export function createAlert(alert) {
  return request('/alerts', {
    method: 'POST',
    body: JSON.stringify(alert),
  });
}

export function deleteAlert(id) {
  return request(`/alerts/${id}`, { method: 'DELETE' });
}

export function getHistory() {
  return request('/history');
}
