const menuToggle = document.querySelector(".menu-toggle");
const mobileNav = document.querySelector(".mobile-nav");

menuToggle.addEventListener("click", () => {
  const open = mobileNav.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.setAttribute("aria-label", open ? "Cerrar menú" : "Abrir menú");
});

document.querySelectorAll(".mobile-nav a").forEach((link) => {
  link.addEventListener("click", () => {
    mobileNav.classList.remove("open");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Abrir menú");
  });
});

document.querySelector(".theme-toggle").addEventListener("click", () => {
  document.body.classList.toggle("dark");
  localStorage.setItem("edelweiss-theme", document.body.classList.contains("dark") ? "dark" : "light");
});

// El tema oscuro guardado se aplica en un script al inicio del <body>, para evitar el destello claro.

// --- Pie de página ---
document.querySelector("#year").textContent = new Date().getFullYear();

// --- Reserva: pestañas "Agendar en línea" / "Por WhatsApp" ---
const tabs = Array.from(document.querySelectorAll(".booking-tab"));
const calendarEmbed = document.querySelector("#calendar-embed");
const bookingUrl = (calendarEmbed.dataset.bookingUrl || "").trim();

function selectTab(tab) {
  tabs.forEach((t) => {
    const selected = t === tab;
    t.setAttribute("aria-selected", String(selected));
    t.tabIndex = selected ? 0 : -1;
    document.getElementById(t.getAttribute("aria-controls")).hidden = !selected;
  });
}

tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => selectTab(tab));
  tab.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const next = tabs[(i + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    selectTab(next);
    next.focus();
  });
});

if (bookingUrl) {
  // Google Calendar: la URL de "Insertar en sitio web" ya trae ?gv=true; se agrega si falta.
  const iframe = document.createElement("iframe");
  iframe.src = bookingUrl.includes("gv=true") ? bookingUrl : bookingUrl + (bookingUrl.includes("?") ? "&" : "?") + "gv=true";
  iframe.title = "Calendario de citas de Edelweiss";
  iframe.loading = "lazy";
  calendarEmbed.appendChild(iframe);
  // Respaldo: abrir la agenda en Google si el calendario no carga dentro de la web.
  document.querySelector("#calendar-open").href = iframe.src;
  document.querySelector("#calendar-fallback").hidden = false;
} else if (location.protocol === "file:" || ["localhost", "127.0.0.1"].includes(location.hostname)) {
  // Vista previa local sin calendario: se muestra un recuadro de muestra.
  calendarEmbed.innerHTML =
    '<div class="calendar-placeholder"><div><strong>Aquí aparecerá el calendario de citas</strong>' +
    '<p>Pegue la URL de su Agenda de citas de Google en <code>data-booking-url</code> (ver admin-gmail/LEEME.md).</p></div></div>';
} else {
  // Web publicada sin calendario configurado: se muestra solo la reserva por WhatsApp.
  selectTab(document.querySelector("#tab-wa"));
  document.querySelector(".booking-tabs").classList.add("single");
}

// Botones que llevan a "Pida su cita":
// - "Agendar cita" abre la pestaña del calendario.
// - Todo botón de WhatsApp (data-booking="wa") abre el formulario de WhatsApp.
// Desde una tarjeta de servicio, el motivo queda elegido en el formulario.
document.querySelectorAll('a[href="#reservar"]').forEach((link) => {
  link.addEventListener("click", () => {
    const wantsWa = link.dataset.booking === "wa";
    const onlineAvailable = !document.querySelector(".booking-tabs").classList.contains("single");
    selectTab(document.querySelector(wantsWa || !onlineAvailable ? "#tab-wa" : "#tab-online"));

    const card = link.closest(".service-card");
    const service = link.dataset.service || (card && card.querySelector("[data-service]")?.dataset.service);
    if (service) {
      document.querySelector("#issue").value = service;
      agendaPickService(service);
    }

    if (wantsWa) {
      const next = service ? "#name" : "#issue";
      setTimeout(() => document.querySelector(next).focus({ preventScroll: true }), 50);
    }
  });
});

// --- WhatsApp: elegir día (próximos 14) y horario con botones ---
const DAYS_AHEAD = 14;
const waState = { day: null, slot: null };
const waDays = [];
const today = new Date();
today.setHours(0, 0, 0, 0);
for (let i = 0; i < DAYS_AHEAD; i++) {
  const d = new Date(today);
  d.setDate(today.getDate() + i);
  waDays.push(d);
}
const fmtDay = (d) => d.toLocaleDateString("es-PE", { weekday: "long", day: "numeric", month: "long" }).replace(/^./, (c) => c.toUpperCase());
const shortDow = (d) => (d.getTime() === today.getTime() ? "Hoy" : d.toLocaleDateString("es-PE", { weekday: "short" }).replace(".", ""));

document.querySelector("#wa-days").innerHTML = waDays.map((d, i) =>
  `<button type="button" class="chip day" data-day="${i}" aria-pressed="false" aria-label="${fmtDay(d)}">` +
  `<small>${shortDow(d)}</small><b>${d.getDate()}</b><small>${d.toLocaleDateString("es-PE", { month: "short" }).replace(".", "")}</small></button>`
).join("");

function syncWa() {
  document.querySelectorAll("#wa-days .chip").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.day) === waState.day)));
  document.querySelectorAll("#wa-slots .chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.slot === waState.slot)));
  const parts = [];
  if (waState.day != null) parts.push(fmtDay(waDays[waState.day]));
  if (waState.slot) parts.push(waState.slot.toLowerCase());
  document.querySelector("#wa-summary").textContent = parts.length ? `Su solicitud: ${parts.join(", ")}.` : "Elija un día y un horario (opcional).";
}

document.querySelector("#booking-form").addEventListener("click", (e) => {
  const b = e.target.closest("button.chip");
  if (!b) return;
  if (b.dataset.day != null) waState.day = Number(b.dataset.day) === waState.day ? null : Number(b.dataset.day);
  if (b.dataset.slot) waState.slot = b.dataset.slot === waState.slot ? null : b.dataset.slot;
  syncWa();
});

// Al corregir el nombre, se quita el aviso de "nombre y apellido".
document.querySelector("#name").addEventListener("input", (e) => e.target.setCustomValidity(""));

document.querySelector("#booking-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const issue = document.querySelector("#issue").value;
  const nameInput = document.querySelector("#name");
  const name = nameInput.value.trim().replace(/\s+/g, " ");

  // Pide al menos nombre y apellido (dos palabras).
  nameInput.setCustomValidity(name && name.split(" ").length < 2 ? "Escriba su nombre y apellido." : "");

  if (!issue || !name || !event.target.checkValidity()) {
    event.target.reportValidity();
    return;
  }

  const message = [
    "Hola Edelweiss, vi su página web y quisiera reservar una cita.",
    `Problema: ${issue}`,
    `Día: ${waState.day != null ? fmtDay(waDays[waState.day]) : "A coordinar"}`,
    `Horario: ${waState.slot || "A coordinar"}`,
    `Nombre y apellido: ${name}`,
    "",
    "Quedo atento(a) a su confirmación."
  ].join("\n");

  window.open(`https://wa.me/51904306375?text=${encodeURIComponent(message)}`, "_blank", "noopener");
});

// --- Agenda propia (Apps Script + Google Calendar, hora de Lima) ---
// Si data-api-url está vacía o la API falla, queda el calendario de Google como respaldo.
const agenda = document.querySelector("#agenda");
const agendaApi = (agenda.dataset.apiUrl || "").trim();
const ag = { service: null, day: null, time: null, days: [] };
const LIMA = "America/Lima";
const limaDate = (iso) => new Date(`${iso}T12:00:00-05:00`);
const agFmtLong = (iso) => limaDate(iso).toLocaleDateString("es-PE", { timeZone: LIMA, weekday: "long", day: "numeric", month: "long" }).replace(/^./, (c) => c.toUpperCase());
const agFmtTime = (t) => {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function agendaPickService(service) {
  if (agenda.hidden) return;
  if ([...document.querySelectorAll("#agenda-services .chip")].some((b) => b.dataset.service === service)) {
    ag.service = service;
    agendaSync();
  }
}

function agendaRenderDays() {
  document.querySelector("#agenda-days").innerHTML = ag.days.map((d, i) => {
    const dt = limaDate(d.date);
    const dow = dt.toLocaleDateString("es-PE", { timeZone: LIMA, weekday: "short" }).replace(".", "");
    const mon = dt.toLocaleDateString("es-PE", { timeZone: LIMA, month: "short" }).replace(".", "");
    const full = !d.slots.length;
    return `<button type="button" class="chip day" data-agday="${i}" aria-pressed="false" ${full ? "disabled" : ""} aria-label="${esc(agFmtLong(d.date))}${full ? ", sin horarios" : ""}">` +
      `<small>${esc(dow)}</small><b>${dt.toLocaleDateString("es-PE", { timeZone: LIMA, day: "numeric" })}</b><small>${esc(mon)}</small></button>`;
  }).join("");
}

function agendaRenderSlots() {
  const box = document.querySelector("#agenda-slots");
  const d = ag.days[ag.day];
  if (!d) { box.innerHTML = '<p class="agenda-empty">Elija un día para ver las horas libres.</p>'; return; }
  box.innerHTML = d.slots.map((t) => `<button type="button" class="chip" data-agtime="${esc(t)}" aria-pressed="false">${agFmtTime(t)}</button>`).join("");
}

function agendaSync() {
  document.querySelectorAll("#agenda-services .chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.service === ag.service)));
  document.querySelectorAll("#agenda-days .chip").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.agday) === ag.day)));
  document.querySelectorAll("#agenda-slots .chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.agtime === ag.time)));
  const parts = [ag.service, ag.day != null && agFmtLong(ag.days[ag.day].date), ag.time && agFmtTime(ag.time)].filter(Boolean);
  document.querySelector("#agenda-summary").textContent = parts.length ? `Su cita: ${parts.join(" · ")}` : "Elija servicio, día y hora.";
}

async function agendaLoad(keepSelection) {
  const res = await fetch(`${agendaApi}?action=slots`, { cache: "no-store" });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error);
  ag.days = data.days;
  if (!keepSelection) {
    document.querySelector("#agenda-services").innerHTML = data.services.map((s) =>
      `<button type="button" class="chip" data-service="${esc(s)}" aria-pressed="false">${esc(s)}</button>`).join("");
  }
  ag.day = ag.days.findIndex((d) => d.slots.length);
  if (ag.day < 0) ag.day = null;
  ag.time = null;
  agendaRenderDays();
  agendaRenderSlots();
  agendaSync();
}

if (agendaApi) {
  agendaLoad(false).then(() => {
    agenda.hidden = false;
    document.querySelector("#calendar-google").hidden = true;
  }).catch(() => { /* Se queda el calendario de Google. */ });
}

document.querySelector("#agenda-form").addEventListener("click", (e) => {
  const b = e.target.closest("button.chip");
  if (!b || b.disabled) return;
  if (b.dataset.service) ag.service = b.dataset.service;
  if (b.dataset.agday != null) { ag.day = Number(b.dataset.agday); ag.time = null; agendaRenderSlots(); }
  if (b.dataset.agtime) ag.time = b.dataset.agtime;
  document.querySelector("#agenda-error").textContent = "";
  agendaSync();
});

document.querySelector("#agenda-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = document.querySelector("#agenda-error");
  const btn = e.target.querySelector(".agenda-submit");
  const name = document.querySelector("#ag-name").value.trim().replace(/\s+/g, " ");
  const phone = document.querySelector("#ag-phone").value.trim();
  const email = document.querySelector("#ag-email").value.trim();

  if (!ag.service) return (err.textContent = "Elija un servicio.");
  if (ag.day == null || !ag.time) return (err.textContent = "Elija día y hora.");
  if (name.split(" ").length < 2) { err.textContent = "Escriba su nombre y apellido."; return document.querySelector("#ag-name").focus(); }
  if (phone.replace(/\D/g, "").length < 9) { err.textContent = "Escriba un número de celular válido."; return document.querySelector("#ag-phone").focus(); }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = "El correo no es válido."; return document.querySelector("#ag-email").focus(); }

  err.textContent = "";
  btn.disabled = true;
  btn.textContent = "Reservando…";
  const date = ag.days[ag.day].date;
  try {
    // text/plain evita la verificación previa (CORS) de Apps Script.
    const res = await fetch(agendaApi, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ name, phone, email, service: ag.service, date, time: ag.time, website: document.querySelector("#ag-website").value })
    });
    const data = await res.json();
    if (!data.ok) {
      err.textContent = data.error || "No se pudo reservar. Intente otra hora.";
      await agendaLoad(true).catch(() => {});
      return;
    }
    document.querySelector("#agenda-done-text").textContent =
      `${ag.service} · ${agFmtLong(date)} a las ${agFmtTime(ag.time)} (hora de Lima). ` +
      (email ? "Le enviamos la invitación a su correo. " : "") + "Le esperamos en C. los Palmitos 393, San Juan de Lurigancho.";
    e.target.hidden = true;
    const done = document.querySelector("#agenda-done");
    done.hidden = false;
    done.focus();
  } catch (_) {
    err.textContent = "No hay conexión con la agenda. Intente de nuevo o reserve por WhatsApp.";
  } finally {
    btn.disabled = false;
    btn.textContent = "Confirmar cita";
  }
});
