export function parseDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function formatDate(value) {
  return parseDate(value).toLocaleDateString('es-EC', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function daysUntil(value, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((parseDate(value) - today) / 86400000);
}

export function getLotCountdown(lot, now = new Date()) {
  const daysRemaining = daysUntil(lot.dueDate, now);
  return {
    daysRemaining,
    daysElapsed: Math.max(0, Math.min(8, 8 - daysRemaining)),
    progress: Math.max(0, Math.min(1, daysRemaining / 8)),
  };
}
