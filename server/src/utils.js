export const STATES = ['Pendiente', 'En proceso', 'Terminado', 'Entregado'];
export const PRIORITIES = ['Baja', 'Media', 'Alta'];

export const asyncRoute = handler => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

export function isText(value, maxLength = 160) {
  return typeof value === 'string'
    && value.trim().length > 0
    && value.trim().length <= maxLength;
}

export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

export function isDatabaseId(value) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return false;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0;
}

export function mapLot(row) {
  const receivedDate = row.fecha_ingreso instanceof Date
    ? row.fecha_ingreso.toISOString().slice(0, 10)
    : String(row.fecha_ingreso).slice(0, 10);
  const dueDate = new Date(`${receivedDate}T00:00:00Z`);
  dueDate.setUTCDate(dueDate.getUTCDate() + 8);

  return {
    id: Number(row.id),
    code: row.codigo,
    model: row.modelo || '',
    quantity: row.cantidad == null ? null : Number(row.cantidad),
    intermediary: row.encargado_username || row.intermediario || '',
    assignedUserId: row.encargado_id ? Number(row.encargado_id) : null,
    assignedWorkers: row.assignedWorkers || [],
    assignedWorkerIds: (row.assignedWorkers || []).map(worker => worker.id),
    completedQuantity: Number(row.cantidad_terminada ?? 0),
    receivedDate,
    dueDate: dueDate.toISOString().slice(0, 10),
    status: row.estado,
    createdAt: row.creado_en,
    updatedAt: row.actualizado_en,
  };
}

export function mapAlert(row) {
  return {
    id: Number(row.id),
    title: row.titulo,
    description: row.descripcion || '',
    priority: 'Alta',
    dueDate: row.fecha_recordatorio,
    lotId: row.lote_id ? Number(row.lote_id) : null,
    lotCode: row.codigo_lote || null,
    lotModel: row.modelo_lote || null,
    resolved: Boolean(row.resuelta),
    createdAt: row.creada_en,
  };
}

export function mapHistory(row) {
  return {
    id: Number(row.id),
    lotCode: row.codigo_lote,
    action: row.accion,
    details: row.detalles,
    createdAt: row.creado_en,
  };
}
