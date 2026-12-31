/**
 * Edelweiss podología y estética spa
 * Punto de entrada único de la aplicación web.
 *
 * - Público (web de clientes): GET ?action=slots y POST de reserva.
 * - Panel (edelweiss.pe/admin): POST { action: 'admin', token, fn, args }.
 *   El token es el inicio de sesión de Google; se verifica antes de ejecutar nada.
 */

const GOOGLE_CLIENT_ID = '639955444471-u9ms2qvj7e1ek6upbifqs355sm8208r6.apps.googleusercontent.com';

// Funciones del panel que se pueden llamar desde edelweiss.pe/admin.
const ADMIN_API = {
  whoami: function () { return assertAdmin_(); },
  listPatients: listPatients,
  getPatient: getPatient,
  savePatient: savePatient,
  deletePatient: deletePatient,
  restorePatient: restorePatient,
  addHistory: addHistory,
  updateHistory: updateHistory,
  setSummarySent: setSummarySent,
  uploadDocument: uploadDocument,
  deleteDocument: deleteDocument,
  listProducts: listProducts,
  saveProduct: saveProduct,
  addMovement: addMovement,
  listMovements: listMovements,
  getAgenda: getAgenda,
  setAppointmentStatus: setAppointmentStatus,
  createPatientFromAppointment: createPatientFromAppointment,
  createAppointment: createAppointment,
  setAppointmentPhone: setAppointmentPhone,
  getCobros: getCobros,
  saveCobro: saveCobro,
  addPago: addPago,
  anularPago: anularPago,
  anularCobro: anularCobro
};

let CURRENT_EMAIL_ = '';

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'slots';
  if (action === 'slots') return publicSlots_();
  return json_({ ok: false, error: 'Acción no válida.' });
}

function doPost(e) {
  let d;
  try {
    d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'Solicitud no válida.' });
  }
  if (d.action === 'admin') return adminCall_(d);
  return publicBook_(d); // Reserva desde la web (sin "action", como siempre).
}

function adminCall_(d) {
  try {
    CURRENT_EMAIL_ = verifyGoogleToken_(String(d.token || ''));
    assertAdmin_();
    const fn = ADMIN_API[d.fn];
    if (!fn) throw new Error('Función no disponible.');
    const result = fn.apply(null, Array.isArray(d.args) ? d.args : []);
    return json_({ ok: true, result: result === undefined ? null : result });
  } catch (err) {
    return json_({ ok: false, error: err && err.message ? err.message : String(err), auth: /autoriz|sesión/i.test(String(err && err.message)) });
  } finally {
    CURRENT_EMAIL_ = '';
  }
}

// Verifica el token de "Iniciar sesión con Google" y devuelve el correo.
function verifyGoogleToken_(token) {
  if (!token) throw new Error('Inicie sesión con Google.');
  const cache = CacheService.getScriptCache();
  const key = 'tok_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  const hit = cache.get(key);
  if (hit) return hit;

  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('La sesión expiró. Vuelva a iniciar sesión.');
  const info = JSON.parse(res.getContentText());
  if (info.aud !== GOOGLE_CLIENT_ID) throw new Error('Sesión no válida para este panel.');
  if (String(info.email_verified) !== 'true') throw new Error('Correo de Google no verificado.');
  const ttl = Math.min(Number(info.exp) - Math.floor(Date.now() / 1000), 1800);
  if (!(ttl > 30)) throw new Error('La sesión expiró. Vuelva a iniciar sesión.');
  const email = String(info.email).toLowerCase();
  cache.put(key, email, ttl);
  return email;
}

// Ejecutar UNA VEZ desde el editor de Apps Script para aceptar los permisos
// (Calendar, Sheets, Drive y conexión externa para verificar el inicio de sesión).
function autorizar() {
  UrlFetchApp.fetch('https://www.google.com', { muteHttpExceptions: true });
  CalendarApp.getDefaultCalendar().getName();
  SpreadsheetApp.getActive().getName();
  DriveApp.getRootFolder().getName();
  Logger.log('Permisos listos. Administradores: ' + PropertiesService.getScriptProperties().getProperty('ADMIN_EMAILS'));
}
