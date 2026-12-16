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

// --- Pie de página: año y acceso de administración (solo si tiene URL) ---
document.querySelector("#year").textContent = new Date().getFullYear();
const adminLink = document.querySelector("#admin-link");
if (adminLink.getAttribute("href")) adminLink.hidden = false;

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
    if (service) document.querySelector("#issue").value = service;

    if (wantsWa) {
      const next = service ? "#name" : "#issue";
      setTimeout(() => document.querySelector(next).focus({ preventScroll: true }), 50);
    }
  });
});

// Al corregir el nombre, se quita el aviso de "nombre y apellido".
document.querySelector("#name").addEventListener("input", (e) => e.target.setCustomValidity(""));

document.querySelector("#booking-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const issue = document.querySelector("#issue").value;
  const when = document.querySelector("#when").value;
  const date = document.querySelector("#date").value;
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
    `Para cuándo: ${when || "No indicado"}`,
    `Día y hora: ${date || "No indicado"}`,
    `Nombre y apellido: ${name}`
  ].join("\n");

  window.open(`https://wa.me/51904306375?text=${encodeURIComponent(message)}`, "_blank", "noopener");
});
