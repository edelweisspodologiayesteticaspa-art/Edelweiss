# Edelweiss: panel de administración — versión 1.0.0

Todo se hace con **la cuenta Gmail del consultorio: `edelweisspodologiayesteticaspa@gmail.com`**
(sin tildes: Gmail no las admite). Antes de empezar, active la
**verificación en 2 pasos** en esa cuenta (myaccount.google.com > Seguridad).
Esa cuenta protege las historias clínicas.

> ⚠️ Esta es la primera versión publicada del panel y utiliza Google Sheets y Drive.
> La versión 1.0.0 no constituye una auditoría de seguridad ni una certificación de
> cumplimiento. Antes de registrar historias clínicas reales, confirme los permisos,
> las copias de respaldo y los requisitos de privacidad aplicables. Las historias
> clínicas contienen datos de salud protegidos por la Ley 29733.

---

## 1. Reservas en línea (Agenda de citas de Google Calendar)

1. Entre a calendar.google.com > **Crear** > **Agenda de citas**.
2. Configure:
   - Título: «Atención podológica», duración (ej. 45 min).
   - **Disponibilidad general**: días y horas de atención.
   - **Período de reserva**: con cuánta anticipación mínima se puede reservar y hasta cuántos días adelante.
   - **Citas reservadas**: tiempo de descanso entre citas y máximo de citas por día.
   - **Formulario de reserva**: además de nombre y correo, agregue *Teléfono/WhatsApp* y
     una pregunta *«¿Qué le molesta?»*.
3. Guarde. Luego **Compartir** > **Insertar en el sitio web** > **Calendario intercalado** y copie
   la dirección que está dentro de `src="..."`. Empieza con
   `https://calendar.google.com/calendar/appointments/schedules/...`.
4. En `index.html` péguela en `data-booking-url=""` (busque `calendar-embed`).

**Título de las citas en el calendario.** Google titula cada reserva como
«Atención podológica (Nombre)». Para que aparezca como **«Cita: Nombre»**, después de instalar
el panel (sección 2) elija en Apps Script la función **activarRenombrarCitas** y pulse **Ejecutar**
una sola vez, aceptando el permiso de Calendar. Desde ahí, cada reserva nueva se renombra en
5 minutos o menos. Si cambia el título de la agenda, cambie también `BOOKING_TITLE` en Code.gs.

Cada reserva aparece sola en el Google Calendar del consultorio, con aviso en el celular.
Los horarios ocupados se bloquean y la persona que reservó recibe un correo de confirmación.
Las citas que lleguen por **WhatsApp** hay que agregarlas a mano en el calendario,
para que ese horario no quede libre en la web.

## 2. Panel de administración (pacientes e historia clínica)

1. En drive.google.com cree una **hoja de cálculo** llamada «Edelweiss – Pacientes (PRUEBA)».
2. En la hoja: **Extensiones** > **Apps Script**.
3. Borre el contenido de `Código.gs` y pegue el de **Code.gs**.
4. Con **+** > **HTML** cree un archivo llamado exactamente **Index** y pegue el contenido de **Index.html**.
5. Guarde. Arriba elija la función **setup** y pulse **Ejecutar**.
   Google pedirá permisos. Si aparece «Google no ha verificado esta app», es normal porque
   el script es suyo: **Configuración avanzada** > **Ir a … (no seguro)** > **Permitir**.
   Esto crea las pestañas de la hoja y la carpeta de Drive «Edelweiss - Historias clínicas».
6. **Implementar** > **Nueva implementación** > tipo **Aplicación web**:
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Solo yo**
7. Copie la URL de la aplicación web (termina en `/exec`) y guárdela como marcador privado
   en el navegador de la cuenta del consultorio. Abra el panel directamente desde ese marcador;
   no agregue la URL al sitio web ni la comparta con pacientes.

### Cómo se usa
- **Pacientes**: buscar, crear y editar datos y antecedentes (diabetes, alergias, medicamentos).
- **Historia clínica**: cada atención con fecha, motivo, evaluación, diagnóstico, tratamiento,
  indicaciones para casa (selección múltiple) y próximo control. Las atenciones no se editan ni se
  borran: se agrega otra. Cada atención permite imprimir o guardar un resumen informativo con el
  logo como PDF y preparar un mensaje de WhatsApp con el diagnóstico y las indicaciones para casa.
  WhatsApp requiere que se revise y envíe el mensaje; el PDF debe guardarse y adjuntarse manualmente.
- **Documentos y fotos del caso**: subir PDF o fotos (máx. 10 MB) a la carpeta privada de Drive
  de cada paciente. Para fotos clínicas, elija **Foto del antes** o **Foto del después** e indique
  el caso o tratamiento con la misma descripción en ambas para identificarlas y compararlas.
- **Inventario**: productos con categoría, unidad, stock mínimo, costo y precio de venta.
  Para cargar lo que hay, use **+ Entrada** para sumar unidades o **= Ajuste** para establecer el
  conteo real. Cada movimiento queda en el historial. Los productos que llegan al mínimo aparecen
  como «Por reponer».
- La pestaña **registro** de la hoja anota quién hizo cada cambio y cuándo.

### Cargar los productos iniciales
Una vez instalado el panel, elija la función **cargarProductosIniciales** y pulse **Ejecutar**.
Crea los productos de `INITIAL_PRODUCTS` que falten y deja en cero el stock de los ya existentes,
registrando los ajustes en el historial. Ejecútela una sola vez, antes de empezar a cargar existencias;
las ejecuciones posteriores no modifican el inventario.

### Vista previa sin Google
Si abre `Index.html` directamente en el navegador, funciona en **modo vista previa** con datos
de ejemplo que se borran al recargar la página. Sirve para revisar el diseño. Dentro de
Apps Script ese modo no se activa.

### Si ya había instalado una versión anterior
Vuelva a ejecutar **setup** una vez para crear las pestañas nuevas (`productos`, `movimientos`) y la
columna `momento` de los documentos. No borra ni cambia lo que ya existe.

### Si cambia el código
Después de pegar una versión nueva: **Implementar** > **Gestionar implementaciones** > editar (lápiz)
> Versión: **Nueva versión** > Implementar. La URL no cambia; siga accediendo desde su marcador privado.

### Seguridad
- Solo entra quien inicie sesión con la cuenta del consultorio. Además, el script revisa la
  lista `ADMIN_EMAILS` (Apps Script > Configuración del proyecto > Propiedades del script).
- No comparta la hoja ni la carpeta de Drive con nadie.
