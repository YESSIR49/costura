import test from 'node:test';
import assert from 'node:assert/strict';
import { isDatabaseId, isDate, isText, mapAlert, mapLot } from './utils.js';

test('isDate accepts real calendar dates and rejects malformed dates', () => {
  assert.equal(isDate('2024-02-29'), true);
  assert.equal(isDate('2026-02-29'), false);
  assert.equal(isDate('2026-02-31'), false);
  assert.equal(isDate('2026-2-01'), false);
  assert.equal(isDate(null), false);
});

test('isText validates trimmed text and length', () => {
  assert.equal(isText(' Modelo ', 10), true);
  assert.equal(isText('   ', 10), false);
  assert.equal(isText('demasiado largo', 5), false);
  assert.equal(isText(12), false);
});

test('isDatabaseId accepts only positive decimal identifiers', () => {
  assert.equal(isDatabaseId('1'), true);
  assert.equal(isDatabaseId('001'), true);
  assert.equal(isDatabaseId('0'), false);
  assert.equal(isDatabaseId('-1'), false);
  assert.equal(isDatabaseId('1abc'), false);
});

test('mapLot calculates the eight-day deadline without timezone drift', () => {
  const lot = mapLot({
    id: 1,
    codigo: '014',
    modelo: 'Vestido',
    cantidad: 5,
    intermediario: 'Taller',
    fecha_ingreso: '2024-02-25',
    estado: 'Pendiente',
    creado_en: '2024-02-25 12:00:00',
    actualizado_en: '2024-02-25 12:00:00',
  });
  assert.equal(lot.receivedDate, '2024-02-25');
  assert.equal(lot.dueDate, '2024-03-04');
  assert.equal(lot.quantity, 5);
});

test('mapLot keeps missing registration details pending until a worker fills them', () => {
  const lot = mapLot({
    id: 2,
    codigo: '019',
    modelo: null,
    cantidad: null,
    intermediario: null,
    encargado_id: 7,
    encargado_username: 'trabajador',
    cantidad_terminada: null,
    fecha_ingreso: '2026-10-01',
    estado: 'Pendiente',
  });

  assert.equal(lot.model, '');
  assert.equal(lot.quantity, null);
  assert.equal(lot.intermediary, 'trabajador');
  assert.equal(lot.assignedUserId, 7);
  assert.equal(lot.completedQuantity, 0);
  assert.equal(lot.status, 'Pendiente');
});

test('mapLot includes the assigned work team', () => {
  const lot = mapLot({
    id: 3,
    codigo: '020',
    modelo: 'Camisa',
    cantidad: 200,
    encargado_id: 7,
    encargado_username: 'encargado',
    cantidad_terminada: 0,
    fecha_ingreso: '2026-10-01',
    estado: 'En proceso',
    assignedWorkers: [{ id: 7, username: 'encargado' }, { id: 8, username: 'trabajador2' }],
  });

  assert.deepEqual(lot.assignedWorkerIds, [7, 8]);
  assert.deepEqual(lot.assignedWorkers, [
    { id: 7, username: 'encargado' },
    { id: 8, username: 'trabajador2' },
  ]);
});

test('mapAlert exposes every alert as high priority', () => {
  const alert = mapAlert({
    id: 1,
    titulo: 'Entrega',
    prioridad: 'Baja',
    resuelta: 0,
    creada_en: '2026-10-01 10:00:00',
  });

  assert.equal(alert.priority, 'Alta');
});
