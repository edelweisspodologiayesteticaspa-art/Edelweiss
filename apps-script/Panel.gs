/**
 * Edelweiss podología y estética spa
 * Panel de administración: pacientes, historias, documentos, inventario y agenda.
 *
 * Las pantallas están en edelweiss.pe/admin; estas funciones se llaman desde Main.gs.
 */

const SHEETS = {
  pacientes: ['id', 'fechaRegistro', 'nombres', 'apellidos', 'dni', 'fechaNacimiento', 'sexo', 'telefono', 'email',
    'direccion', 'diabetes', 'hipertension', 'alergias', 'medicamentos', 'antecedentes', 'carpetaId',
    'eliminadoEl'], // con fecha = ficha eliminada de la lista (se puede recuperar)
  historias: ['id', 'pacienteId', 'fecha', 'motivo', 'evaluacion', 'diagnostico', 'tratamiento', 'indicaciones',
    'proximoControl', 'profesional', 'registradoPor', 'registradoEl',
    'resumenEnviadoEl'], // cuándo se confirmó el envío del resumen por WhatsApp
  // Versión anterior de cada atención editada (la historia clínica no pierde nada).
  historias_cambios: ['id', 'pacienteId', 'fecha', 'motivo', 'evaluacion', 'diagnostico', 'tratamiento', 'indicaciones',
    'proximoControl', 'profesional', 'registradoPor', 'registradoEl', 'editadoPor', 'editadoEl'],
  documentos: ['id', 'pacienteId', 'fecha', 'nombre', 'tipo', 'descripcion', 'archivoId', 'url', 'subidoPor', 'momento',
    'eliminadoEl'], // con fecha = quitado de la ficha; el archivo va a la papelera de Drive
  productos: ['id', 'nombre', 'categoria', 'unidad', 'stock', 'stockMinimo', 'costo', 'precio', 'notas', 'activo', 'creadoEl'],
  movimientos: ['id', 'productoId', 'fecha', 'tipo', 'cantidad', 'stockAnterior', 'stockNuevo', 'motivo', 'usuario'],
  registro: ['fecha', 'usuario', 'accion', 'pacienteId', 'detalle'],
  citas: ['eventId', 'fecha', 'estado', 'pacienteId', 'actualizadoPor', 'actualizadoEl'],
  cobros: ['id', 'citaId', 'pacienteId', 'nombre', 'fecha', 'concepto', 'total', 'estado', 'registradoPor', 'registradoEl',
    'items'], // items: servicios y productos cobrados (JSON)
  pagos: ['id', 'cobroId', 'fecha', 'monto', 'medio', 'estado', 'registradoPor', 'registradoEl']
};

const PRODUCT_FIELDS = ['nombre', 'categoria', 'unidad', 'stockMinimo', 'costo', 'precio', 'notas', 'activo'];
const MOVEMENT_TYPES = ['entrada', 'salida', 'ajuste'];

const PATIENT_FIELDS = ['nombres', 'apellidos', 'dni', 'fechaNacimiento', 'sexo', 'telefono', 'email', 'direccion',
  'diabetes', 'hipertension', 'alergias', 'medicamentos', 'antecedentes'];
const HISTORY_FIELDS = ['fecha', 'motivo', 'evaluacion', 'diagnostico', 'tratamiento', 'indicaciones',
  'proximoControl', 'profesional'];

// Servicios que se eligen solo en el panel; los de la web pública están en SERVICES (Reservas.gs).
const PANEL_SERVICES = ['Verrugas virales', 'Queratoma seborreico',
  'Plasma rico en plaquetas facial', 'Plasma rico en plaquetas capilar', 'Peeling químico facial'];

const ROOT_FOLDER_NAME = 'Edelweiss - Historias clínicas';
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'];
const DOCUMENT_STAGES = ['documento', 'antes', 'despues'];

/* ---------- Instalación (ejecutar una vez desde el editor) ---------- */

function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(SHEETS).forEach(function (name) {
    const sh = ss.getSheetByName(name) || ss.insertSheet(name);
    const headers = SHEETS[name];
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    // Texto plano: evita que Sheets cambie DNI, teléfonos o fechas.
    sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), headers.length).setNumberFormat('@');
  });
  ['Hoja 1', 'Sheet1'].forEach(function (n) {
    const def = ss.getSheetByName(n);
    if (def && ss.getSheets().length > 1) ss.deleteSheet(def);
  });

  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ROOT_FOLDER_ID')) {
    props.setProperty('ROOT_FOLDER_ID', DriveApp.createFolder(ROOT_FOLDER_NAME).getId());
  }
  if (!props.getProperty('ADMIN_EMAILS')) {
    props.setProperty('ADMIN_EMAILS', Session.getEffectiveUser().getEmail());
  }
  Logger.log('Listo. Administrador: ' + props.getProperty('ADMIN_EMAILS'));
}


/* ---------- API (llamada desde Index.html con google.script.run) ---------- */

// Pacientes activos o, con eliminados = true, los que se quitaron de la lista.
function listPatients(eliminados) {
  assertAdmin_();
  ensureSheet_('pacientes');
  const last = {};
  readAll_('historias').forEach(function (h) {
    if (!last[h.pacienteId] || h.fecha > last[h.pacienteId].fecha) last[h.pacienteId] = h;
  });
  return readAll_('pacientes').filter(function (p) { return Boolean(p.eliminadoEl) === (eliminados === true); }).map(function (p) {
    const h = last[p.id] || {};
    return { id: p.id, nombres: p.nombres, apellidos: p.apellidos, dni: p.dni, telefono: p.telefono,
      diabetes: p.diabetes, fechaRegistro: p.fechaRegistro, ultimaAtencion: h.fecha || '', proximoControl: h.proximoControl || '' };
  });
}

function activePatients_() {
  return readAll_('pacientes').filter(function (p) { return !p.eliminadoEl; });
}

// No borra la historia clínica: solo quita la ficha de la lista.
function deletePatient(id) { return markDeleted_(id, true); }
function restorePatient(id) { return markDeleted_(id, false); }

function markDeleted_(id, deleted) {
  const email = assertAdmin_();
  return withLock_(function () {
    ensureSheet_('pacientes');
    const p = findPatient_(id);
    sheet_('pacientes').getRange(p._row, SHEETS.pacientes.indexOf('eliminadoEl') + 1).setValue(deleted ? now_() : '');
    log_(email, deleted ? 'eliminar paciente' : 'recuperar paciente', p.id, p.nombres + ' ' + p.apellidos);
    return true;
  });
}

function getPatient(id) {
  assertAdmin_();
  const p = findPatient_(id);
  delete p._row;
  ensureSheet_('historias_cambios');
  const editado = {};
  readAll_('historias_cambios').forEach(function (c) { editado[c.id] = c.editadoEl; });
  const historias = readAll_('historias').filter(function (h) { return h.pacienteId === id; })
    .map(strip_).sort(function (a, b) { return (b.fecha + b.registradoEl).localeCompare(a.fecha + a.registradoEl); });
  historias.forEach(function (h) { h.editadoEl = editado[h.id] || ''; });
  const documentos = readAll_('documentos').filter(function (d) { return d.pacienteId === id && !d.eliminadoEl; })
    .map(strip_).sort(function (a, b) { return b.fecha.localeCompare(a.fecha); });
  return { paciente: p, historias: historias, documentos: documentos };
}

function savePatient(data) {
  const email = assertAdmin_();
  const d = clean_(data, PATIENT_FIELDS);
  if (!d.nombres.trim() || !d.apellidos.trim()) throw new Error('Nombres y apellidos son obligatorios.');

  return withLock_(function () {
    const all = readAll_('pacientes');
    const id = data && data.id ? String(data.id) : '';
    const same = d.dni && all.filter(function (r) { return r.dni === d.dni && r.id !== id; })[0];
    if (same) {
      throw new Error(same.eliminadoEl ? 'Ese DNI es de una ficha eliminada. Recupérela en Pacientes → Eliminados.' : 'Ya existe un paciente con ese DNI.');
    }
    const sh = sheet_('pacientes');

    if (id) {
      const cur = all.filter(function (r) { return r.id === id; })[0];
      if (!cur) throw new Error('Paciente no encontrado.');
      const merged = Object.assign({}, cur, d);
      sh.getRange(cur._row, 1, 1, SHEETS.pacientes.length).setValues([toRow_('pacientes', merged)]);
      log_(email, 'editar paciente', id, '');
      return id;
    }

    const rec = Object.assign({ id: Utilities.getUuid(), fechaRegistro: now_() }, d);
    rec.carpetaId = rootFolder_().createFolder(folderName_(rec)).getId();
    sh.appendRow(toRow_('pacientes', rec));
    log_(email, 'crear paciente', rec.id, '');
    return rec.id;
  });
}

function addHistory(pacienteId, data) {
  const email = assertAdmin_();
  findPatient_(pacienteId);
  const d = clean_(data, HISTORY_FIELDS);
  if (!d.fecha || !d.motivo.trim() || !d.tratamiento.trim()) {
    throw new Error('Fecha, motivo y tratamiento son obligatorios.');
  }
  return withLock_(function () {
    const rec = Object.assign({ id: Utilities.getUuid(), pacienteId: pacienteId, registradoPor: email, registradoEl: now_() }, d);
    sheet_('historias').appendRow(toRow_('historias', rec));
    log_(email, 'registrar atención', pacienteId, d.fecha + ' · ' + d.motivo);
    return rec.id;
  });
}

// Corrige una atención. Antes de cambiarla copia la versión anterior a "historias_cambios".
function updateHistory(id, data) {
  const email = assertAdmin_();
  const d = clean_(data, HISTORY_FIELDS);
  if (!d.fecha || !d.motivo.trim() || !d.tratamiento.trim()) {
    throw new Error('Fecha, motivo y tratamiento son obligatorios.');
  }
  return withLock_(function () {
    const cur = readAll_('historias').filter(function (h) { return h.id === String(id); })[0];
    if (!cur) throw new Error('Atención no encontrada.');
    ensureSheet_('historias_cambios').appendRow(toRow_('historias_cambios', Object.assign({}, cur, { editadoPor: email, editadoEl: now_() })));
    sheet_('historias').getRange(cur._row, 1, 1, SHEETS.historias.length).setValues([toRow_('historias', Object.assign({}, cur, d))]);
    log_(email, 'editar atención', cur.pacienteId, d.fecha + ' · ' + d.motivo);
    return cur.id;
  });
}

// WhatsApp no informa si el mensaje salió: lo confirma quien lo envió, desde el panel.
function setSummarySent(id, sent) {
  const email = assertAdmin_();
  return withLock_(function () {
    ensureSheet_('historias');
    const h = readAll_('historias').filter(function (r) { return r.id === String(id); })[0];
    if (!h) throw new Error('Atención no encontrada.');
    const when = sent ? now_() : '';
    sheet_('historias').getRange(h._row, SHEETS.historias.indexOf('resumenEnviadoEl') + 1).setValue(when);
    log_(email, sent ? 'resumen enviado' : 'resumen marcado como no enviado', h.pacienteId, h.fecha + ' · ' + h.motivo);
    return when;
  });
}

function uploadDocument(pacienteId, file) {
  const email = assertAdmin_();
  const p = findPatient_(pacienteId);
  if (!file || !file.base64 || !file.name) throw new Error('No se recibió el archivo.');
  if (ALLOWED_TYPES.indexOf(file.mimeType) === -1) throw new Error('Solo se aceptan PDF o imágenes (JPG, PNG, WEBP, HEIC).');
  const momento = String(file.momento || 'documento').toLowerCase();
  if (DOCUMENT_STAGES.indexOf(momento) === -1) throw new Error('Selecciona un tipo de archivo válido.');
  if (momento !== 'documento' && file.mimeType.indexOf('image/') !== 0) {
    throw new Error('Las fotos del antes y después deben ser imágenes.');
  }
  const descripcion = String(file.descripcion || '').trim().slice(0, 500);
  if (momento !== 'documento' && !descripcion) {
    throw new Error('Indica el caso o tratamiento para identificar las fotos.');
  }

  const bytes = Utilities.base64Decode(file.base64);
  if (bytes.length > MAX_FILE_BYTES) throw new Error('El archivo supera los 10 MB.');

  return withLock_(function () {
    const folder = patientFolder_(p);
    const created = folder.createFile(Utilities.newBlob(bytes, file.mimeType, String(file.name).slice(0, 200)));
    const rec = {
      id: Utilities.getUuid(), pacienteId: pacienteId, fecha: now_(), nombre: created.getName(),
      tipo: file.mimeType, descripcion: descripcion, momento: momento,
      archivoId: created.getId(), url: created.getUrl(), subidoPor: email
    };
    sheet_('documentos').appendRow(toRow_('documentos', rec));
    log_(email, 'subir documento', pacienteId, rec.nombre);
    return rec.id;
  });
}

// Quita un archivo de la ficha y lo manda a la papelera de Drive (se puede recuperar por 30 días).
function deleteDocument(id) {
  const email = assertAdmin_();
  return withLock_(function () {
    ensureSheet_('documentos');
    const d = readAll_('documentos').filter(function (r) { return r.id === String(id); })[0];
    if (!d || d.eliminadoEl) throw new Error('Archivo no encontrado o ya eliminado.');
    let file = null;
    try { file = DriveApp.getFileById(d.archivoId); } catch (e) { /* ya no está en Drive: solo se quita de la ficha */ }
    if (file) file.setTrashed(true);
    sheet_('documentos').getRange(d._row, SHEETS.documentos.indexOf('eliminadoEl') + 1).setValue(now_());
    log_(email, 'eliminar documento', d.pacienteId, d.nombre);
    return true;
  });
}

/* ---------- Calendario: renombrar reservas a "Cita: Nombre" ---------- */

// Debe coincidir con el título de la Agenda de citas en Google Calendar.
const BOOKING_TITLE = 'Atención podológica';

// Google titula cada reserva "Atención podológica (Nombre)". Esto la cambia a "Cita: Nombre".
// Corre sola cada 5 minutos (ver activarRenombrarCitas).
function renameBookings() {
  const escaped = BOOKING_TITLE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp('^' + escaped + '\\s*\\((.+)\\)\\s*$');
  const start = new Date(Date.now() - 24 * 3600 * 1000);
  const end = new Date(Date.now() + 180 * 24 * 3600 * 1000);
  CalendarApp.getDefaultCalendar().getEvents(start, end).forEach(function (ev) {
    const m = ev.getTitle().match(pattern);
    if (m) ev.setTitle('Cita: ' + m[1].trim());
  });
}

// Ejecutar una vez desde el editor. Crea el disparador de cada 5 minutos (sin duplicarlo).
function activarRenombrarCitas() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'renameBookings') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('renameBookings').timeBased().everyMinutes(5).create();
  renameBookings();
  Logger.log('Listo: las reservas se renombran a "Cita: Nombre" cada 5 minutos.');
}

/* ---------- Carga inicial de productos (ejecutar una vez desde el editor) ---------- */

const INITIAL_PRODUCTS = [
  { nombre: 'Fungiderm crema antimicótico 30 g', stock: 0 },
  { nombre: 'Mupiderm crema antibiótico secante 30 g', stock: 0 },
  { nombre: 'Cicafort crema antibiótico regeneradora 30 g', stock: 0 },
  { nombre: 'Cicafort crema antibiótico regeneradora 15 g', stock: 0 },
  { nombre: 'Terbinafina 8% + urea 10% gotas antimicótico 30 ml', stock: 0 },
  { nombre: 'Terbiderm 8% gotas antimicótico 30 ml', stock: 0 },
  { nombre: 'Amorolderm 8% gotas antimicótico 30 ml', stock: 0 },
  { nombre: 'Amorolderm 8% + ácido undecilénico 10% gotas antimicótico 30 ml', stock: 0 },
  { nombre: 'Talderm talco antimicótico 80 g', stock: 0 },
  { nombre: 'Desinfectante de calzado 120 ml', stock: 0 }
];

// Crea el catálogo una sola vez y registra como ajuste el stock inicial en cero.
function cargarProductosIniciales() {
  const email = assertAdmin_();
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('INVENTARIO_INICIAL_CARGADO') === 'true') {
    Logger.log('La carga inicial ya se realizó; no se modificó el inventario.');
    return;
  }
  const existentes = readAll_('productos');
  let creados = 0;
  let ajustados = 0;
  INITIAL_PRODUCTS.forEach(function (item) {
    const actual = existentes.filter(function (p) {
      return p.nombre.trim().toLowerCase() === item.nombre.toLowerCase();
    })[0];
    if (!actual) {
      saveProduct({
        nombre: item.nombre, categoria: 'Productos de venta', unidad: 'unidades',
        stockInicial: item.stock, stockMinimo: 1, costo: 0, precio: 0, activo: 'Sí', notas: ''
      });
      creados++;
    } else if (num_(actual.stock) !== item.stock) {
      withLock_(function () {
        applyMovement_(email, actual.id, 'ajuste', item.stock, 'Stock inicial establecido en 0');
      });
      ajustados++;
    }
  });
  props.setProperty('INVENTARIO_INICIAL_CARGADO', 'true');
  Logger.log('Carga inicial completada. Productos creados: ' + creados + '; stocks ajustados: ' + ajustados);
}

/* ---------- Inventario ---------- */

function listProducts() {
  assertAdmin_();
  return readAll_('productos').map(function (p) {
    p = strip_(p);
    ['stock', 'stockMinimo', 'costo', 'precio'].forEach(function (k) { p[k] = num_(p[k]) || 0; });
    return p;
  });
}

function saveProduct(data) {
  const email = assertAdmin_();
  const d = clean_(data, PRODUCT_FIELDS);
  if (!d.nombre.trim()) throw new Error('El nombre del producto es obligatorio.');
  ['stockMinimo', 'costo', 'precio'].forEach(function (k) {
    const n = d[k] === '' ? 0 : num_(d[k]);
    if (!(n >= 0)) throw new Error('Revise los números: deben ser 0 o más.');
    d[k] = String(n);
  });
  d.activo = d.activo === 'No' ? 'No' : 'Sí';

  return withLock_(function () {
    const all = readAll_('productos');
    const id = data && data.id ? String(data.id) : '';
    const name = d.nombre.trim().toLowerCase();
    if (all.some(function (r) { return r.nombre.trim().toLowerCase() === name && r.id !== id; })) {
      throw new Error('Ya existe un producto con ese nombre.');
    }
    const sh = sheet_('productos');

    if (id) {
      const cur = all.filter(function (r) { return r.id === id; })[0];
      if (!cur) throw new Error('Producto no encontrado.');
      // El stock no se cambia al editar: solo con movimientos, para que quede registro.
      const merged = Object.assign({}, cur, d, { stock: cur.stock });
      sh.getRange(cur._row, 1, 1, SHEETS.productos.length).setValues([toRow_('productos', merged)]);
      log_(email, 'editar producto', '', d.nombre);
      return id;
    }

    const rec = Object.assign({ id: Utilities.getUuid(), stock: '0', creadoEl: now_() }, d);
    sh.appendRow(toRow_('productos', rec));
    log_(email, 'crear producto', '', d.nombre);

    const inicial = num_(data.stockInicial);
    if (inicial > 0) applyMovement_(email, rec.id, 'entrada', inicial, 'Stock inicial');
    return rec.id;
  });
}

function addMovement(productoId, mov) {
  const email = assertAdmin_();
  const tipo = String(mov && mov.tipo || '');
  const cantidad = num_(mov && mov.cantidad);
  if (MOVEMENT_TYPES.indexOf(tipo) === -1) throw new Error('Tipo de movimiento no válido.');
  if (!(cantidad >= 0) || (tipo !== 'ajuste' && cantidad === 0)) throw new Error('Ingrese una cantidad válida.');
  return withLock_(function () {
    return applyMovement_(email, String(productoId), tipo, cantidad, String(mov.motivo || '').slice(0, 300));
  });
}

function listMovements(productoId) {
  assertAdmin_();
  return readAll_('movimientos').filter(function (m) { return m.productoId === String(productoId); })
    .map(strip_).reverse().slice(0, 100);
}

// Llamar siempre dentro de withLock_.
function applyMovement_(email, productoId, tipo, cantidad, motivo) {
  const p = readAll_('productos').filter(function (r) { return r.id === productoId; })[0];
  if (!p) throw new Error('Producto no encontrado.');
  const prev = num_(p.stock) || 0;
  let next = tipo === 'entrada' ? prev + cantidad : tipo === 'salida' ? prev - cantidad : cantidad;
  next = Math.round(next * 1000) / 1000;
  if (next < 0) throw new Error('No hay stock suficiente: quedan ' + prev + ' ' + (p.unidad || 'unidades') + '.');

  sheet_('productos').getRange(p._row, SHEETS.productos.indexOf('stock') + 1).setValue(String(next));
  sheet_('movimientos').appendRow(toRow_('movimientos', {
    id: Utilities.getUuid(), productoId: productoId, fecha: now_(), tipo: tipo, cantidad: cantidad,
    stockAnterior: prev, stockNuevo: next, motivo: motivo, usuario: email
  }));
  log_(email, tipo + ' de inventario', '', p.nombre + ': ' + prev + ' → ' + next);
  return next;
}

function num_(v) {
  if (v == null || String(v).trim() === '') return NaN;
  return Number(String(v).trim().replace(',', '.'));
}

/* ---------- Agenda: citas del día desde Google Calendar ---------- */

const AGENDA_TZ = 'America/Lima';
const APPT_STATES = ['programada', 'confirmada', 'atendida', 'no_asistio', 'cancelada'];

// Citas de un día (yyyy-MM-dd, hora de Lima) con su estado guardado en la hoja "citas".
function getAgenda(dateStr) {
  assertAdmin_();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateStr || '') ? dateStr : Utilities.formatDate(new Date(), AGENDA_TZ, 'yyyy-MM-dd');
  const start = new Date(date + 'T00:00:00-05:00');
  const end = new Date(start.getTime() + 86400000);
  const states = {};
  citasSheet_();
  readAll_('citas').forEach(function (c) { states[c.eventId] = c; });
  const patients = activePatients_();
  const cobros = {};
  const sueltos = []; // cobros de ese día hechos con «Nuevo cobro», sin cita vinculada
  loadCobros_().forEach(function (c) {
    if (c.citaId) cobros[c.citaId] = { total: c.total, saldo: c.saldo };
    else if (c.fecha === date) sueltos.push(c);
  });

  const items = CalendarApp.getDefaultCalendar().getEvents(start, end).filter(function (ev) {
    return !ev.isAllDayEvent();
  }).map(function (ev) {
    const id = ev.getId() + '|' + ev.getStartTime().getTime();
    const info = parseAppointment_(ev);
    const saved = states[id] || {};
    let pacienteId = patients.some(function (p) { return p.id === saved.pacienteId; }) ? saved.pacienteId : '';
    if (!pacienteId && info.isAppointment) {
      const match = findPatientByContact_(patients, info.name, info.phone);
      if (match) pacienteId = match.id;
    }
    const ficha = pacienteId && patients.filter(function (p) { return p.id === pacienteId; })[0];
    return {
      id: id,
      date: date,
      start: Utilities.formatDate(ev.getStartTime(), AGENDA_TZ, 'HH:mm'),
      end: Utilities.formatDate(ev.getEndTime(), AGENDA_TZ, 'HH:mm'),
      title: ev.getTitle(),
      isAppointment: info.isAppointment,
      name: info.name,
      service: info.service,
      phone: info.phone || (ficha && ficha.telefono) || '', // si no está en Calendar, el de la ficha
      estado: saved.estado || 'programada',
      pacienteId: pacienteId,
      cobro: cobros[id] || null
    };
  });
  items.sort(function (a, b) { return a.start.localeCompare(b.start); });
  matchLooseCobros_(items, sueltos);
  return { date: date, items: items, libres: freeSlots_(date) };
}

// Une cada cobro sin cita con la cita del mismo paciente ese día (primero las atendidas).
function matchLooseCobros_(items, sueltos) {
  sueltos.forEach(function (c) {
    const options = items.filter(function (a) {
      if (!a.isAppointment || a.cobro || a.estado === 'cancelada' || a.estado === 'no_asistio') return false;
      return c.pacienteId && a.pacienteId ? c.pacienteId === a.pacienteId : normName_(c.nombre) === normName_(a.name);
    });
    const a = options.filter(function (x) { return x.estado === 'atendida'; })[0] || options[0];
    if (a) a.cobro = { total: c.total, saldo: c.saldo };
  });
}

// Horarios de atención (SCHEDULE, en Reservas.gs) aún libres ese día. El panel no exige anticipación mínima.
function freeSlots_(date) {
  const from = limaDate_(date, '00:00');
  const busy = busyRanges_(from, new Date(from.getTime() + 86400000));
  return (SCHEDULE[weekday_(date)] || []).filter(function (time) {
    const start = limaDate_(date, time);
    const end = new Date(start.getTime() + DURATION_MIN * 60000);
    return start.getTime() > Date.now() && !busy.some(function (b) { return overlaps_(start, end, b); });
  });
}

// Agenda una cita desde el panel y la crea en Google Calendar.
function createAppointment(data) {
  const email = assertAdmin_();
  const d = clean_(data, ['nombre', 'pacienteId', 'celular', 'servicio', 'fecha', 'hora', 'duracion']);
  const name = clip_(d.nombre, 80);
  const phone = formatPhone_(clip_(d.celular, 20));
  const minutes = Number(d.duracion) || DURATION_MIN;
  if (!name) throw new Error('Indique el nombre del paciente.');
  if (phone && phone.replace(/\D/g, '').length < 9) throw new Error('El celular debe tener 9 dígitos.');
  if (d.servicio && SERVICES.concat(PANEL_SERVICES).indexOf(d.servicio) === -1) throw new Error('Elija un servicio de la lista.');
  if (!isDate_(d.fecha) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.hora)) throw new Error('Elija día y hora.');
  if (d.fecha < limaToday_()) throw new Error('No se puede agendar en un día pasado.');
  if (minutes < 15 || minutes > 240) throw new Error('Duración no válida.');
  if (d.pacienteId) findPatient_(d.pacienteId);

  const start = limaDate_(d.fecha, d.hora);
  const end = new Date(start.getTime() + minutes * 60000);
  const id = withLock_(function () {
    if (busyRanges_(start, end).some(function (b) { return overlaps_(start, end, b); })) {
      throw new Error('Ese horario se cruza con otra cita o bloqueo del calendario.');
    }
    const ev = cal_().createEvent('Cita: ' + name + (d.servicio ? ' · ' + d.servicio : ''), start, end, {
      location: CLINIC_ADDRESS,
      description: ['Cita agendada desde el panel', d.servicio && 'Servicio: ' + d.servicio, 'Nombre: ' + name,
        phone && 'Celular: ' + phone].filter(Boolean).join('\n')
    });
    return ev.getId() + '|' + start.getTime();
  });
  // La cita ya existe en Calendar: si falla lo que sigue, no se informa como error para no duplicarla.
  try {
    if (d.pacienteId) setAppointmentStatus(id, d.fecha, 'programada', d.pacienteId);
    log_(email, 'agendar cita', d.pacienteId, d.fecha + ' ' + d.hora + ' · ' + name);
  } catch (err) { console.error(err); }
  return id;
}

function setAppointmentStatus(id, date, estado, pacienteId) {
  const email = assertAdmin_();
  if (APPT_STATES.indexOf(estado) === -1) throw new Error('Estado no válido.');
  return withLock_(function () {
    const sh = citasSheet_();
    const cur = readAll_('citas').filter(function (c) { return c.eventId === String(id); })[0];
    const rec = { eventId: String(id), fecha: String(date || ''), estado: estado,
      pacienteId: pacienteId || (cur && cur.pacienteId) || '', actualizadoPor: email, actualizadoEl: now_() };
    if (cur) sh.getRange(cur._row, 1, 1, SHEETS.citas.length).setValues([toRow_('citas', rec)]);
    else sh.appendRow(toRow_('citas', rec));
    return true;
  });
}

// Reconoce las reservas de la web ("Cita: Nombre · Servicio") y las de Google
// ("Cita: Nombre" o "Atención podológica (Nombre)"); el resto son bloqueos (almuerzo, etc.).
function parseAppointment_(ev) {
  const title = ev.getTitle() || '';
  const desc = ev.getDescription() || '';
  let m = title.match(/^Cita:\s*(.+?)(?:\s*·\s*(.+))?$/);
  const g = title.match(/^(.+?)\s*\((.+)\)\s*$/);
  const service = (desc.match(/Servicio:\s*(.+)/) || [])[1] || (m && m[2]) || (g && g[1]) || '';
  const name = (m && m[1]) || (g && g[2]) || (desc.match(/Nombre:\s*(.+)/) || [])[1] || '';
  const phoneMatch = desc.match(/(?:Celular|Tel[eé]fono|WhatsApp)[^:\n]*:\s*([+\d][\d\s-]{7,})/i) || desc.match(/(\+?51)?\s?9\d{2}[\s-]?\d{3}[\s-]?\d{3}/);
  const phone = formatPhone_(phoneMatch ? (phoneMatch[1] && phoneMatch[1].length > 4 ? phoneMatch[1] : phoneMatch[0]) : '');
  const parsed = Boolean(m || g || /Reserva desde la web/.test(desc));
  // Evento creado a mano en Calendar con solo el nombre: también es cita, salvo bloqueos.
  const plain = !parsed && title.trim() && !BLOCK_RE.test(title);
  return { isAppointment: Boolean(parsed || plain), name: (name || (plain ? title : '')).trim(), service: service.trim(), phone: phone };
}

const BLOCK_RE = /almuerzo|bloque|descanso|cerrado|feriado|reuni[oó]n|personal|vacaciones|libre|ocupado|no disponible/i;

const normName_ = function (s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
};

// Busca al paciente por los últimos 9 dígitos del celular o, si no hay, por nombre completo.
function findPatientByContact_(patients, name, phone) {
  const digits = String(phone || '').replace(/\D/g, '').slice(-9);
  if (digits.length === 9) {
    const byPhone = patients.filter(function (p) { return String(p.telefono || '').replace(/\D/g, '').slice(-9) === digits; })[0];
    if (byPhone) return byPhone;
  }
  const n = normName_(name);
  if (!n) return null;
  return patients.filter(function (p) { return normName_(p.nombres + ' ' + p.apellidos) === n; })[0] || null;
}

// Crea una ficha mínima (nombre y celular) desde una cita de Calendar y la vincula a la cita.
function createPatientFromAppointment(id, date, name, phone) {
  const email = assertAdmin_();
  const full = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!full) throw new Error('La cita no tiene nombre.');
  const pacienteId = withLock_(function () {
    const existing = findPatientByContact_(activePatients_(), full, phone);
    if (existing) return existing.id;
    const parts = full.split(' ');
    const rec = { id: Utilities.getUuid(), fechaRegistro: now_(), nombres: parts.length > 2 ? parts.slice(0, -2).join(' ') : parts[0],
      apellidos: parts.length > 2 ? parts.slice(-2).join(' ') : parts.slice(1).join(' '), telefono: String(phone || '').trim().slice(0, 30) };
    rec.carpetaId = rootFolder_().createFolder(folderName_(rec)).getId();
    sheet_('pacientes').appendRow(toRow_('pacientes', rec));
    log_(email, 'crear paciente desde agenda', rec.id, full);
    return rec.id;
  });
  const cur = readAll_('citas').filter(function (c) { return c.eventId === String(id); })[0];
  setAppointmentStatus(id, date, (cur && cur.estado) || 'programada', pacienteId);
  return pacienteId;
}

function citasSheet_() { return ensureSheet_('citas'); }

// Guarda el celular en la ficha del paciente de la cita (crea la ficha si aún no tiene).
function setAppointmentPhone(id, date, name, pacienteId, phone) {
  const email = assertAdmin_();
  const tel = formatPhone_(clip_(phone, 20));
  const digits = tel.replace(/\D/g, '').length;
  if (digits < 11 || digits > 15) throw new Error('Escriba un celular de 9 dígitos que empiece en 9.');
  // Sin pasar el celular: así no se vincula a un familiar que use el mismo número.
  const pid = pacienteId ? String(pacienteId) : createPatientFromAppointment(id, date, name, '');
  return withLock_(function () {
    const p = findPatient_(pid);
    sheet_('pacientes').getRange(p._row, SHEETS.pacientes.indexOf('telefono') + 1).setValue(/^\+/.test(tel) ? "'" + tel : tel);
    log_(email, 'guardar celular', pid, '');
    return pid;
  });
}

// Crea la hoja si el panel ya estaba instalado antes de que existiera.
function ensureSheet_(name) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    const headers = SHEETS[name];
    try {
      sh = ss.insertSheet(name);
    } catch (e) { // otra llamada simultánea la acaba de crear
      sh = ss.getSheetByName(name);
      if (!sh) throw e;
      return sh;
    }
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(2, 1, sh.getMaxRows() - 1, headers.length).setNumberFormat('@');
  } else if (sh.getLastColumn() < SHEETS[name].length) { // columnas agregadas en una versión posterior
    const from = sh.getLastColumn() + 1;
    const extra = SHEETS[name].slice(from - 1);
    sh.getRange(1, from, 1, extra.length).setValues([extra]).setFontWeight('bold');
    sh.getRange(2, from, sh.getMaxRows() - 1, extra.length).setNumberFormat('@');
  }
  return sh;
}

/* ---------- Ayudantes ---------- */

function assertAdmin_() {
  // CURRENT_EMAIL_ lo fija Main.gs después de verificar el inicio de sesión de Google.
  const email = (CURRENT_EMAIL_ || '').toLowerCase();
  const allowed = (PropertiesService.getScriptProperties().getProperty('ADMIN_EMAILS') || '')
    .toLowerCase().split(',').map(function (s) { return s.trim(); }).filter(String);
  if (!email || allowed.indexOf(email) === -1) throw new Error('Acceso no autorizado.');
  return email;
}

function sheet_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('Falta la hoja "' + name + '". Ejecute setup() una vez.');
  return sh;
}

function readAll_(name) {
  const sh = sheet_(name);
  const headers = SHEETS[name];
  const last = sh.getLastRow();
  if (last < 2) return [];
  // getDisplayValues devuelve texto: google.script.run no admite objetos Date.
  return sh.getRange(2, 1, last - 1, headers.length).getDisplayValues().map(function (row, i) {
    const o = { _row: i + 2 };
    headers.forEach(function (h, j) { o[h] = h === 'telefono' ? formatPhone_(row[j]) : row[j]; });
    return o;
  }).filter(function (o) { return o[headers[0]] !== ''; });
}

function findPatient_(id) {
  const p = readAll_('pacientes').filter(function (r) { return r.id === String(id); })[0];
  if (!p) throw new Error('Paciente no encontrado.');
  return p;
}

function toRow_(name, obj) {
  return SHEETS[name].map(function (h) {
    const v = obj[h] == null ? '' : h === 'telefono' ? formatPhone_(obj[h]) : String(obj[h]);
    // Evita que un texto que empiece con = + @ se interprete como fórmula.
    return /^[=+@]/.test(v) ? "'" + v : v;
  });
}

// Los celulares sin código de país son de Perú: 999888777 → +51 999 888 777.
// Fijos y números de otros países (con +) quedan como se escribieron.
function formatPhone_(v) {
  const raw = String(v || '').replace(/^'/, '').trim();
  const m = raw.replace(/\D/g, '').match(/^(?:(?:00)?51)?(9\d{8})$/);
  if (!m || (/^\+/.test(raw) && !/^\+\s*51/.test(raw))) return raw;
  return '+51 ' + m[1].replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3');
}

function clean_(obj, fields) {
  const o = {};
  fields.forEach(function (f) { o[f] = obj && obj[f] != null ? String(obj[f]).slice(0, 5000) : ''; });
  return o;
}

function strip_(o) { delete o._row; return o; }

function now_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function rootFolder_() {
  const id = PropertiesService.getScriptProperties().getProperty('ROOT_FOLDER_ID');
  if (!id) throw new Error('Ejecute setup() una vez antes de usar el panel.');
  return DriveApp.getFolderById(id);
}

function folderName_(p) {
  return p.apellidos + ', ' + p.nombres + (p.dni ? ' - ' + p.dni : '');
}

function patientFolder_(p) {
  try {
    if (p.carpetaId) return DriveApp.getFolderById(p.carpetaId);
  } catch (e) { /* carpeta borrada: se crea otra */ }
  const folder = rootFolder_().createFolder(folderName_(p));
  const col = SHEETS.pacientes.indexOf('carpetaId') + 1;
  sheet_('pacientes').getRange(p._row, col).setValue(folder.getId());
  return folder;
}

function log_(usuario, accion, pacienteId, detalle) {
  sheet_('registro').appendRow(toRow_('registro', {
    fecha: now_(), usuario: usuario, accion: accion, pacienteId: pacienteId, detalle: detalle
  }));
}
