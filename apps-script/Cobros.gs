/**
 * Edelweiss podología y estética spa
 * Cobros: total por atención y pagos (uno o varios) de cada cobro.
 *
 * Nada se borra: un pago o cobro equivocado se anula y queda en la hoja.
 */

const PAY_METHODS = ['yape', 'plin', 'efectivo', 'tarjeta'];
const MAX_AMOUNT = 100000;
const MAX_ITEMS = 30;

// Resumen de un día (yyyy-MM-dd) y de su mes, cobros del día y todo lo que falta cobrar.
function getCobros(dateStr) {
  assertAdmin_();
  const date = isDate_(dateStr) ? dateStr : limaToday_();
  const all = loadCobros_();
  const resumen = { dia: 0, mes: 0, porCobrar: 0, medios: {} };
  PAY_METHODS.forEach(function (m) { resumen.medios[m] = 0; });

  all.forEach(function (c) {
    resumen.porCobrar = cents_(resumen.porCobrar + c.saldo);
    c.pagos.forEach(function (p) {
      if (p.fecha.slice(0, 7) === date.slice(0, 7)) resumen.mes = cents_(resumen.mes + p.monto);
      if (p.fecha !== date) return;
      resumen.dia = cents_(resumen.dia + p.monto);
      resumen.medios[p.medio] = cents_((resumen.medios[p.medio] || 0) + p.monto);
    });
  });

  return {
    date: date,
    resumen: resumen,
    delDia: all.filter(function (c) {
      return c.fecha === date || c.pagos.some(function (p) { return p.fecha === date; });
    }),
    pendientes: all.filter(function (c) { return c.saldo > 0; })
      .sort(function (a, b) { return a.fecha.localeCompare(b.fecha); })
  };
}

// Crea el cobro de una atención (varios servicios y productos) y, si se indica un monto, su primer pago.
// Los productos del inventario se descuentan del stock; si no alcanza, se cobra igual y se avisa en sinStock.
function saveCobro(data) {
  const email = assertAdmin_();
  const d = clean_(data, ['citaId', 'pacienteId', 'nombre', 'fecha', 'concepto', 'total', 'monto', 'medio', 'fechaPago']);
  const nombre = d.nombre.trim().slice(0, 160);
  if (!nombre) throw new Error('Indique el nombre del paciente.');
  if (!isDate_(d.fecha)) throw new Error('Indique la fecha de la atención.');
  const items = cobroItems_(data && data.items);
  const total = amount_(items.length ? items.reduce(function (s, i) { return s + i.cantidad * i.precio; }, 0) : d.total, 'total');
  const pago = d.monto.trim() && num_(d.monto) !== 0 ? checkPago_({ monto: d.monto, medio: d.medio, fecha: d.fechaPago }, total) : null;
  if (d.pacienteId) findPatient_(d.pacienteId);

  return withLock_(function () {
    const sh = ensureSheet_('cobros');
    ensureSheet_('pagos');
    if (d.citaId && readAll_('cobros').some(function (c) { return c.citaId === d.citaId && c.estado !== 'anulado'; })) {
      throw new Error('Esta cita ya tiene un cobro registrado.');
    }
    const products = {};
    if (items.some(function (i) { return i.productoId; })) {
      readAll_('productos').forEach(function (p) { products[p.id] = { nombre: p.nombre, stock: num_(p.stock) || 0 }; });
    }
    const sinStock = [];
    items.forEach(function (i) {
      if (!i.productoId) return;
      const p = products[i.productoId];
      if (!p) throw new Error('Producto no encontrado: ' + i.nombre);
      i.nombre = p.nombre;
      if (p.stock >= i.cantidad) { p.stock -= i.cantidad; i.descontado = i.cantidad; }
      else sinStock.push(p.nombre);
    });
    const concepto = items.length ? items.map(function (i) { return (i.cantidad > 1 ? i.cantidad + ' × ' : '') + i.nombre; }).join(', ') : d.concepto.trim();
    const rec = { id: Utilities.getUuid(), citaId: d.citaId, pacienteId: d.pacienteId, nombre: nombre, fecha: d.fecha,
      concepto: concepto.slice(0, 300), total: total, estado: 'activo', registradoPor: email, registradoEl: now_(),
      items: items.length ? JSON.stringify(items) : '' };
    sh.appendRow(toRow_('cobros', rec));
    if (pago) appendPago_(email, rec.id, pago);
    items.forEach(function (i) { if (i.descontado) applyMovement_(email, i.productoId, 'salida', i.descontado, 'Venta a ' + nombre); });
    log_(email, 'registrar cobro', d.pacienteId, nombre + ' · S/ ' + total + (pago ? ' · pagó S/ ' + pago.monto + ' (' + pago.medio + ')' : ''));
    return { id: rec.id, sinStock: sinStock };
  });
}

function addPago(cobroId, data) {
  const email = assertAdmin_();
  return withLock_(function () {
    const c = findCobro_(cobroId);
    const pago = checkPago_(data || {}, c.saldo);
    appendPago_(email, c.id, pago);
    log_(email, 'registrar pago', c.pacienteId, c.nombre + ' · S/ ' + pago.monto + ' (' + pago.medio + ')');
    return true;
  });
}

function anularPago(pagoId) {
  const email = assertAdmin_();
  return withLock_(function () {
    ensureSheet_('pagos');
    const p = readAll_('pagos').filter(function (r) { return r.id === String(pagoId); })[0];
    if (!p || p.estado === 'anulado') throw new Error('Pago no encontrado o ya anulado.');
    sheet_('pagos').getRange(p._row, SHEETS.pagos.indexOf('estado') + 1).setValue('anulado');
    log_(email, 'anular pago', '', 'Pago ' + p.id + ' · S/ ' + p.monto + ' (' + p.medio + ') del ' + p.fecha);
    return true;
  });
}

function anularCobro(cobroId) {
  const email = assertAdmin_();
  return withLock_(function () {
    const c = findCobro_(cobroId);
    if (c.pagos.length) throw new Error('Anule primero los pagos de este cobro.');
    const row = readAll_('cobros').filter(function (r) { return r.id === c.id; })[0]._row;
    sheet_('cobros').getRange(row, SHEETS.cobros.indexOf('estado') + 1).setValue('anulado');
    c.items.forEach(function (i) { // devuelve al inventario lo que se había descontado
      if (i.descontado) applyMovement_(email, i.productoId, 'entrada', i.descontado, 'Cobro anulado de ' + c.nombre);
    });
    log_(email, 'anular cobro', c.pacienteId, c.nombre + ' · S/ ' + c.total + ' del ' + c.fecha);
    return true;
  });
}

/* ---------- Ayudantes de cobros ---------- */

// Cobros activos con sus pagos vigentes, pagado y saldo calculados.
function loadCobros_() {
  ensureSheet_('cobros');
  ensureSheet_('pagos');
  const byCobro = {};
  readAll_('pagos').forEach(function (p) {
    if (p.estado === 'anulado') return;
    (byCobro[p.cobroId] = byCobro[p.cobroId] || []).push({ id: p.id, fecha: p.fecha, monto: num_(p.monto) || 0, medio: p.medio });
  });
  return readAll_('cobros').filter(function (c) { return c.estado !== 'anulado'; }).map(function (c) {
    const pagos = byCobro[c.id] || [];
    const total = num_(c.total) || 0;
    const pagado = cents_(pagos.reduce(function (s, p) { return s + p.monto; }, 0));
    return { id: c.id, citaId: c.citaId, pacienteId: c.pacienteId, nombre: c.nombre, fecha: c.fecha, concepto: c.concepto,
      items: parseItems_(c.items), total: total, pagado: pagado, saldo: Math.max(cents_(total - pagado), 0), pagos: pagos };
  });
}

function parseItems_(json) {
  try { return json ? JSON.parse(json) : []; } catch (e) { return []; }
}

// Valida las líneas del cobro: { nombre, productoId (si es del inventario), cantidad, precio }.
function cobroItems_(list) {
  if (!Array.isArray(list)) return [];
  if (list.length > MAX_ITEMS) throw new Error('Son demasiadas líneas en un solo cobro.');
  return list.map(function (x) {
    const i = clean_(x, ['nombre', 'productoId', 'cantidad', 'precio']);
    const nombre = clip_(i.nombre, 120);
    const cantidad = num_(i.cantidad);
    const precio = cents_(num_(i.precio));
    if (!nombre) throw new Error('Elija el servicio o producto en cada línea.');
    if (!(cantidad >= 1) || cantidad > 999 || cantidad % 1 !== 0) throw new Error('Cantidad no válida: ' + nombre + '.');
    if (!(precio >= 0) || precio > MAX_AMOUNT) throw new Error('Escriba el precio de ' + nombre + '.');
    return { nombre: nombre, productoId: i.productoId, cantidad: cantidad, precio: precio };
  });
}

function findCobro_(id) {
  const c = loadCobros_().filter(function (r) { return r.id === String(id); })[0];
  if (!c) throw new Error('Cobro no encontrado.');
  return c;
}

function checkPago_(p, max) {
  const monto = amount_(p.monto, 'monto');
  if (monto > max) throw new Error('El pago supera el saldo: quedan S/ ' + max.toFixed(2) + '.');
  if (PAY_METHODS.indexOf(p.medio) === -1) throw new Error('Elija el medio de pago.');
  const fecha = p.fecha || limaToday_();
  if (!isDate_(fecha)) throw new Error('Fecha de pago no válida.');
  if (fecha > limaToday_()) throw new Error('La fecha del pago no puede ser futura.');
  return { monto: monto, medio: p.medio, fecha: fecha };
}

// Llamar siempre dentro de withLock_.
function appendPago_(email, cobroId, pago) {
  sheet_('pagos').appendRow(toRow_('pagos', { id: Utilities.getUuid(), cobroId: cobroId, fecha: pago.fecha, monto: pago.monto,
    medio: pago.medio, estado: 'activo', registradoPor: email, registradoEl: now_() }));
}

function amount_(v, label) {
  const n = cents_(num_(v));
  if (!(n > 0) || n > MAX_AMOUNT) throw new Error('Ingrese un ' + label + ' válido.');
  return n;
}

function cents_(n) { return Math.round(n * 100) / 100; }

function isDate_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || ''); }

function limaToday_() { return Utilities.formatDate(new Date(), AGENDA_TZ, 'yyyy-MM-dd'); }
