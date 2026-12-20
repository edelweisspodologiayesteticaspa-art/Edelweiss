/**
 * Edelweiss podología y estética spa
 * Panel de administración — VERSIÓN DE PRUEBA con Google (Sheets + Drive)
 *
 * Instalación: ver LEEME.md en esta misma carpeta.
 * Se pega en Extensiones > Apps Script de una hoja de cálculo del Gmail del consultorio.
 */

const SHEETS = {
  pacientes: ['id', 'fechaRegistro', 'nombres', 'apellidos', 'dni', 'fechaNacimiento', 'sexo', 'telefono', 'email',
    'direccion', 'diabetes', 'hipertension', 'alergias', 'medicamentos', 'antecedentes', 'carpetaId'],
  historias: ['id', 'pacienteId', 'fecha', 'motivo', 'evaluacion', 'diagnostico', 'tratamiento', 'indicaciones',
    'proximoControl', 'profesional', 'registradoPor', 'registradoEl'],
  documentos: ['id', 'pacienteId', 'fecha', 'nombre', 'tipo', 'descripcion', 'archivoId', 'url', 'subidoPor', 'momento'],
  productos: ['id', 'nombre', 'categoria', 'unidad', 'stock', 'stockMinimo', 'costo', 'precio', 'notas', 'activo', 'creadoEl'],
  movimientos: ['id', 'productoId', 'fecha', 'tipo', 'cantidad', 'stockAnterior', 'stockNuevo', 'motivo', 'usuario'],
  registro: ['fecha', 'usuario', 'accion', 'pacienteId', 'detalle']
};

const PRODUCT_FIELDS = ['nombre', 'categoria', 'unidad', 'stockMinimo', 'costo', 'precio', 'notas', 'activo'];
const MOVEMENT_TYPES = ['entrada', 'salida', 'ajuste'];

const PATIENT_FIELDS = ['nombres', 'apellidos', 'dni', 'fechaNacimiento', 'sexo', 'telefono', 'email', 'direccion',
  'diabetes', 'hipertension', 'alergias', 'medicamentos', 'antecedentes'];
const HISTORY_FIELDS = ['fecha', 'motivo', 'evaluacion', 'diagnostico', 'tratamiento', 'indicaciones',
  'proximoControl', 'profesional'];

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

/* ---------- Web app ---------- */

function doGet() {
  try {
    assertAdmin_();
  } catch (e) {
    return HtmlService.createHtmlOutput('<p style="font-family:sans-serif">Acceso no autorizado.</p>');
  }
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Edelweiss · Administración')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ---------- API (llamada desde Index.html con google.script.run) ---------- */

function listPatients() {
  assertAdmin_();
  return readAll_('pacientes').map(function (p) {
    return { id: p.id, nombres: p.nombres, apellidos: p.apellidos, dni: p.dni, telefono: p.telefono,
      diabetes: p.diabetes, fechaRegistro: p.fechaRegistro };
  });
}

function getPatient(id) {
  assertAdmin_();
  const p = findPatient_(id);
  delete p._row;
  const historias = readAll_('historias').filter(function (h) { return h.pacienteId === id; })
    .map(strip_).sort(function (a, b) { return (b.fecha + b.registradoEl).localeCompare(a.fecha + a.registradoEl); });
  const documentos = readAll_('documentos').filter(function (d) { return d.pacienteId === id; })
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
    if (d.dni && all.some(function (r) { return r.dni === d.dni && r.id !== id; })) {
      throw new Error('Ya existe un paciente con ese DNI.');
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

/* ---------- Ayudantes ---------- */

function assertAdmin_() {
  const email = (Session.getActiveUser().getEmail() || '').toLowerCase();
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
    headers.forEach(function (h, j) { o[h] = row[j]; });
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
    const v = obj[h] == null ? '' : String(obj[h]);
    // Evita que un texto que empiece con = + @ se interprete como fórmula.
    return /^[=+@]/.test(v) ? "'" + v : v;
  });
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
