/**
 * Edelweiss podología y estética spa
 * API pública de reservas: horarios libres + crear cita en Google Calendar.
 *
 * Es un proyecto de Apps Script APARTE del panel de administración (ver LEEME.md).
 * Solo lee la ocupación del calendario y crea citas; no tiene acceso a pacientes.
 */

/* ---------- Configuración (edite aquí) ---------- */

const TZ = 'America/Lima';               // Todas las horas son de Lima (GMT−5).
const CALENDAR_ID = 'primary';           // Calendario del consultorio.
const DURATION_MIN = 60;                 // Duración de cada cita.
const DAYS_AHEAD = 21;                   // Cuántos días hacia adelante se puede reservar.
const MIN_NOTICE_MIN = 120;              // Anticipación mínima (no se reserva con menos de 2 h).
// Horas de inicio por día (0 = domingo … 6 = sábado). Día sin lista = cerrado.
const SCHEDULE = {
  0: ['10:00', '11:10', '12:20', '13:30'],                         // domingo: 10:00 a 15:00
  1: ['10:00', '11:10', '14:40', '15:50', '17:00', '18:10'],
  2: ['10:00', '11:10', '14:40', '15:50', '17:00', '18:10'],
  3: ['10:00', '11:10', '14:40', '15:50', '17:00', '18:10'],
  4: ['10:00', '11:10', '14:40', '15:50', '17:00', '18:10'],
  5: ['10:00', '11:10', '14:40', '15:50', '17:00', '18:10'],
  6: ['10:00', '11:10', '14:40', '15:50', '17:00', '18:10']
};
const SERVICES = [
  'Uña encarnada',
  'Hongos en las uñas',
  'Pie diabético',
  'Atención podológica completa',
  'Limpieza facial personalizada',
  'Eliminación de acrocordones'
];
const CLINIC_ADDRESS = 'C. los Palmitos 393, San Juan de Lurigancho, Lima';

/* ---------- Web app ---------- */

// GET ?action=slots → días con horas libres.
function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'slots';
    if (action !== 'slots') return json_({ ok: false, error: 'Acción no válida.' });
    return json_({ ok: true, tz: TZ, duration: DURATION_MIN, services: SERVICES, days: freeDays_() });
  } catch (err) {
    return json_({ ok: false, error: 'No se pudo leer la agenda.' });
  }
}

// POST (texto JSON) { name, phone, email, service, date: 'yyyy-MM-dd', time: 'HH:mm', website }.
function doPost(e) {
  try {
    const d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (d.website) return json_({ ok: true }); // Trampa anti-bots: campo oculto relleno.

    const name = clip_(d.name, 80);
    const phone = clip_(d.phone, 20);
    const email = clip_(d.email, 120).toLowerCase();
    const service = SERVICES.indexOf(d.service) >= 0 ? d.service : '';
    const date = String(d.date || '');
    const time = String(d.time || '');

    if (name.split(/\s+/).length < 2) return fail_('Escriba su nombre y apellido.');
    if (phone.replace(/\D/g, '').length < 9) return fail_('Escriba un número de celular válido.');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail_('El correo no es válido.');
    if (!service) return fail_('Elija un servicio.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return fail_('Elija día y hora.');

    // Un mismo celular no puede reservar varias veces seguidas.
    const cache = CacheService.getScriptCache();
    const phoneKey = 'tel_' + phone.replace(/\D/g, '');
    if (cache.get(phoneKey)) return fail_('Ya registramos una cita con este número. Si necesita otra, escríbanos por WhatsApp.');

    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const start = limaDate_(date, time);
      if (!isOffered_(date, time, start)) return fail_('Ese horario ya no está disponible. Elija otro.');
      const end = new Date(start.getTime() + DURATION_MIN * 60000);
      if (busyRanges_(start, end).some(function (b) { return overlaps_(start, end, b); })) {
        return fail_('Ese horario acaba de ocuparse. Elija otro.');
      }

      const options = {
        location: CLINIC_ADDRESS,
        description: [
          'Reserva desde la web',
          'Servicio: ' + service,
          'Nombre: ' + name,
          'Celular: ' + phone,
          'Correo: ' + (email || 'No indicado')
        ].join('\n')
      };
      if (email) { options.guests = email; options.sendInvites = true; }
      const ev = cal_().createEvent('Cita: ' + name + ' · ' + service, start, end, options);
      ev.addPopupReminder(60);
      cache.put(phoneKey, '1', 600);
    } finally {
      lock.releaseLock();
    }

    return json_({ ok: true, date: date, time: time, service: service });
  } catch (err) {
    return fail_('No se pudo registrar la cita. Intente de nuevo o escríbanos por WhatsApp.');
  }
}

/* ---------- Disponibilidad ---------- */

function freeDays_() {
  const now = new Date();
  const first = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
  const rangeStart = limaDate_(first, '00:00');
  const rangeEnd = new Date(rangeStart.getTime() + (DAYS_AHEAD + 1) * 86400000);
  const busy = busyRanges_(rangeStart, rangeEnd);
  const days = [];

  for (let i = 0; i < DAYS_AHEAD; i++) {
    const date = Utilities.formatDate(new Date(rangeStart.getTime() + i * 86400000 + 12 * 3600000), TZ, 'yyyy-MM-dd');
    const slots = (SCHEDULE[weekday_(date)] || []).filter(function (time) {
      const start = limaDate_(date, time);
      const end = new Date(start.getTime() + DURATION_MIN * 60000);
      return isOffered_(date, time, start) && !busy.some(function (b) { return overlaps_(start, end, b); });
    });
    days.push({ date: date, weekday: weekday_(date), slots: slots });
  }
  return days;
}

// El horario existe en la configuración y respeta la anticipación mínima.
function isOffered_(date, time, start) {
  const list = SCHEDULE[weekday_(date)] || [];
  const last = limaDate_(Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'), '00:00').getTime() + DAYS_AHEAD * 86400000;
  return list.indexOf(time) >= 0 &&
    start.getTime() >= Date.now() + MIN_NOTICE_MIN * 60000 &&
    start.getTime() < last;
}

// Bloques ocupados. Los eventos de "todo el día" solo bloquean si su título dice
// "cerrado", "feriado" o "bloqueado" (así un cumpleaños no cierra la agenda).
function busyRanges_(from, to) {
  return cal_().getEvents(from, to).filter(function (ev) {
    if (ev.isAllDayEvent()) return /cerrado|feriado|bloquead/i.test(ev.getTitle());
    return true;
  }).map(function (ev) {
    return { start: ev.getStartTime().getTime(), end: ev.getEndTime().getTime() };
  });
}

/* ---------- Ayudantes ---------- */

function cal_() {
  const c = CALENDAR_ID === 'primary' ? CalendarApp.getDefaultCalendar() : CalendarApp.getCalendarById(CALENDAR_ID);
  if (!c) throw new Error('Calendario no encontrado.');
  return c;
}

// Fecha y hora de Lima → Date (Lima no tiene horario de verano: siempre GMT−5).
function limaDate_(date, time) {
  return new Date(date + 'T' + time + ':00-05:00');
}

function weekday_(date) {
  return new Date(date + 'T12:00:00-05:00').getUTCDay();
}

function overlaps_(start, end, b) {
  return start.getTime() < b.end && end.getTime() > b.start;
}

function clip_(v, max) {
  return String(v || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function fail_(msg) { return json_({ ok: false, error: msg }); }

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- Prueba (ejecutar desde el editor) ---------- */

// Muestra en el registro los horarios libres de los próximos días. No crea nada.
function probarDisponibilidad() {
  freeDays_().slice(0, 7).forEach(function (d) { Logger.log(d.date + ': ' + (d.slots.join(', ') || 'sin horarios')); });
}
