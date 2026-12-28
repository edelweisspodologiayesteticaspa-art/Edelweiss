# Agenda propia de la web (reservas en Google Calendar)

La sección «Pida su cita» muestra una agenda con el diseño del sitio. Lee los horarios libres
del Google Calendar del consultorio y, al confirmar, crea la cita en ese calendario.
Todas las horas son de **Lima (GMT−5)**, sin importar desde qué país se abra la web.

Es un proyecto de Apps Script **aparte** del panel de administración: este es público
(cualquiera puede ver horas libres y reservar) y no tiene acceso a pacientes ni a Drive.

## Instalación (una vez, con la cuenta de Google del consultorio)

1. Entre a script.google.com > **Nuevo proyecto**. Nómbrelo «Edelweiss – Reservas web».
2. Borre el contenido de `Código.gs` y pegue el de **Code.gs** de esta carpeta. Guarde.
3. **Configuración del proyecto** (engranaje) > **Zona horaria**: **(GMT-05:00) Lima**.
4. Arriba elija la función **probarDisponibilidad** y pulse **Ejecutar**. Acepte los permisos
   de Calendar (si aparece «Google no ha verificado esta app»: **Configuración avanzada** >
   **Ir a … (no seguro)** > **Permitir**). En el registro verá las horas libres de 7 días.
5. **Implementar** > **Nueva implementación** > tipo **Aplicación web**:
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier persona**
6. Copie la URL (termina en `/exec`) y péguela en `index.html`, en `data-api-url=""`
   (busque `id="agenda"`). Publique la web. Desde ahí se ve la agenda propia; si la URL
   falla, la web vuelve sola al calendario de Google.

## Zona horaria del calendario

En calendar.google.com > **Configuración** > **General** > **Zona horaria**, elija
**(GMT-05:00) Hora de Perú – Lima**, para que las citas se vean a la hora correcta en el celular.

## Horarios y servicios

Se editan al inicio de `Code.gs`:
- `SCHEDULE`: horas de inicio por día (0 = domingo, 1 = lunes … 6 = sábado). Domingo: 10:00, 11:10, 12:20 y 13:30 (atención de 10:00 a 15:00).
  Se copiaron de la agenda de Google actual: 10:00, 11:10, 14:40, 15:50, 17:00 y 18:10.
- `DURATION_MIN` (60), `DAYS_AHEAD` (21 días), `MIN_NOTICE_MIN` (2 horas de anticipación).
- `SERVICES`: deben coincidir con los servicios de la web.

Después de cambiar algo: **Implementar** > **Gestionar implementaciones** > editar (lápiz) >
Versión: **Nueva versión** > Implementar. La URL no cambia.

## Cómo funciona

- Cualquier evento del calendario ocupa ese horario (también las citas de WhatsApp que agregue
  a mano). Para cerrar un día completo, cree un evento de «todo el día» con la palabra
  **Cerrado**, **Feriado** o **Bloqueado** en el título.
- Cada reserva se crea como «Cita: Nombre · Servicio», con celular y correo en la descripción
  y un aviso 1 hora antes. Si el cliente deja su correo, Google le envía la invitación.
- Un mismo celular no puede reservar dos veces en 10 minutos, y la web tiene un campo oculto
  contra bots. Si llegan reservas falsas, avíseme para agregar más protección.
- La Agenda de citas de Google sigue funcionando como respaldo. Para no recibir reservas por
  dos lados, puede dejar de compartir su enlace una vez que la agenda propia esté activa.
