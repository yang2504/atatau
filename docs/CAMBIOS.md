# Cambios y decisiones importantes

## 2026-12-29 — v1.31.0 · Total acordado al reservar y desayunos por fecha

- Recepción puede ingresar tarifas con centavos de Hostelworld y otros canales. Para evitar saldos fraccionarios, el formulario de tarifa común propone redondear el total de la estadía al boliviano más cercano y permite subir, bajar o escribir el total entero. Se conserva la tarifa de referencia y se reparte el importe acordado entre las noches dentro de la transacción de reserva. Los abonos previos y las tarifas especiales por fecha quedan protegidos. Las hojas separadas por habitación conservan su cálculo propio.
- El formulario organiza calendario y desayunos junto a los datos de la reserva y el cobro. La selección por cantidad y por mañana válida alimenta el reporte diario sin alterar la tarifa. Se conservan las fechas seleccionadas al dividir huéspedes y se ajustan al trasladar o recortar la estadía.
- Migración 032 para las mañanas individuales y el origen de los importes por noche. Las reservas anteriores mantienen sus planes completos o sin desayuno y sus importes previos. Antes de actualizar, cerrar Atatau y respaldar la carpeta de datos.
- Pasaron las 43 pruebas de `npm test`, `npm run check` y `npm run build`. Pruebas en Chrome con base temporal en escritorio y móvil de 390 px. Se verificaron selección de fechas, 15 noches de Bs 152,53, cambio de mañanas, reapertura y cobro de Bs 2.288 sin saldo, total manual en grupo y edición de desayunos en una reserva anterior con centavos. Queda pendiente instalar la actualización en recepción.

## 2026-12-29 — v1.30.0 · Redondeo opcional en cobros y caja

- Para evitar centavos pendientes al cobrar un saldo completo, recepción puede mantener el importe exacto o elegir el boliviano inferior o superior. Se aplica a reservas, hojas, servicios y ventas directas del Pub. Se conserva el ajuste por cobro y la tarifa original. Los importes enteros se muestran sin decimales.
- Se añadieron atajos para adelantos, abonos parciales, correcciones, reembolsos, movimientos de caja y tarifas convertidas. Al redondear un abono parcial, se conserva la deuda que aún falta cubrir. Se ampliaron los atajos de moneda extranjera al euro y se separó el redondeo del total con tarjeta para mostrar la comisión efectiva.
- Pasaron las 41 pruebas de `npm test`, la revisión de TypeScript y la compilación. Se verificaron saldo, anulación, corrección, redondeo entre varias noches, tarjeta, euros, caja y stock. En Chrome con base temporal se probaron reserva, pagos completos y parciales, corrección de un servicio pagado, tarjeta, Pub y caja. Se revisó la hoja en pantalla de 390 px. La actualización desde v1.29.0 no requiere migración. Queda pendiente instalarla en recepción.

## 2026-12-28 — v1.29.0 · Resumen desplegable, avisos y lectura de reservas grandes

- El calendario conserva los cuatro contadores en una barra. Las tarjetas se despliegan al pasar el mouse, con teclado o al tocar el título. Se resaltan en ámbar las llegadas y salidas pendientes sin revisar, también en el detalle. Abrir cada lista registra la revisión en ese navegador por usuario y día de Bolivia. Se distinguen las reservas por identificador para avisar aunque el total se mantenga. PAX asignados y plazas libres indican cambios en verde.
- Para recoger cambios de otros equipos, el calendario visible se actualiza cada minuto y al regresar, sin interrumpir los diálogos abiertos. Se conserva el cálculo de ocupación. No hay cambios de esquema.
- Se reforzó el contraste del texto, controles y estados. Se ajustó la cuadrícula para aprovechar el ancho disponible, con acciones compactas en estadías cortas. Las tablas permiten varias líneas y el listado de hojas se reorganiza en pantallas angostas para que un grupo grande no empuje el botón de apertura fuera de la vista.
- Pasaron `npm test` (35 pruebas de backend y 3 de avisos), `npm run check` y `npm run build`. En Chrome con SQLite temporal se probaron mouse, teclado, toque, recarga y una nueva llegada, además de una reserva de 22 PAX en siete habitaciones. A 1280 y 1366 px caben los 14 días. A 1920 px caben 21. Con menos espacio la cuadrícula admite desplazamiento interno. Se revisaron las hojas y el editor hasta 390 px. Pendiente comprobar el resultado con el zoom y la pantalla de recepción.

## 2026-12-22 — Acceso por Radmin sin registrar cada PC

- La versión 1.28.0 incluye **Configurar-Radmin.cmd** para activar desde recepción el acceso por red y volver al uso local. Detecta la dirección del adaptador, respalda los datos y la configuración anterior, y administra una regla de firewall para TCP 3001. La actualización conserva las listas de clientes anteriores hasta activar el nuevo modo.
- Las administradoras pueden incorporarse con su cuenta sin cambiar la configuración de recepción al agregar equipos. Quien alcance la dirección por Radmin puede ver el inicio de sesión. Se mantienen los controles de sesión, rol, Host y Origin. Usar únicamente la red privada del hostel en recepción. No requiere migración.
- Pasaron las 35 pruebas, TypeScript y la compilación. Se probaron ambos modos con conexiones simuladas, el respaldo, la cancelación del permiso y la desactivación. Windows validó la creación de la regla en modo de simulación. En Chrome se registró un egreso de Caja Chica desde una sesión remota simulada y se comprobó en recepción. Se corrigió el indicador de ubicación de los datos. Queda pendiente activar el acceso en recepción y comprobarlo desde otra PC de la red real.

## 2026-12-21 — PAX y hojas de consumo en privadas compartidas

- La asignación física única ocultaba a las personas trasladadas. El calendario, Habitaciones y el detalle de la reserva ahora muestran el PAX de la privada por noche, con las fechas de cada cuenta. Se conserva la ocupación exclusiva para reservas nuevas.
- El recibo del tramo compartido abre una ventana con cada titular, su hoja y el saldo. El rojo se mantiene mientras haya una deuda. El buscador superior, Hojas de consumo y los cargos del Pub reconocen la privada de destino. Los pagos siguen separados y los traslados registrados se leen sin migración.
- Pasaron las 32 pruebas, TypeScript y la compilación. En Chrome, con una cuenta de recepción y una base temporal, se verificaron 3 de 4 PAX, el selector en escritorio y móvil, la búsqueda de la habitación 2, el cobro de Bs 200 y un consumo posterior de Bs 8 en la hoja trasladada. Cambios incluidos en v1.27.3.

## 2026-12-21 — Calendario en reservas vinculadas y traslado para compartir una privada

- Volvió el calendario visual de entrada y salida al editar una reserva vinculada y al alargar su estadía. La llegada registrada sigue fija.
- En traslados completos y parciales se puede elegir una privada ocupada mediante **Compartir con**, con plazas disponibles durante todas las noches. La migración 031 vincula las reservas y conserva sus hojas y cobros. Respaldar la carpeta de datos con Atatau cerrado.
- Pasaron las 31 pruebas, TypeScript y la compilación. En Chrome se verificó el traslado de dos personas a una privada para cuatro que ya tenía dos alojadas, y el cambio de salida en el calendario. Cambios incluidos en v1.27.2.

## 2026-12-21 — Edición después de separar una estadía

- El formulario de una reserva vinculada muestra la llegada y salida, permite cambiar los datos y recuperar **Alargar estadía**. Cada cuenta puede ajustar su salida: el sistema comprueba disponibilidad al ampliar y conserva las noches con abonos o cambios al acortar.
- Se pueden separar de nuevo los huéspedes que quedan en cualquiera de las cuentas vinculadas. La migración 030 conserva las separaciones y traspasos anteriores y permite pasar crédito recibido a otra hoja sin duplicar cobros. Respaldar la base con Atatau cerrado antes de actualizar.
- Pasaron 29 pruebas, TypeScript y compilación. Chrome comprobó la migración de una reserva dividida en v1.27.0, la edición, la ampliación y la segunda división con los abonos originales. Cambios incluidos en v1.27.1.

## 2026-12-21 — Traslado parcial y separación de pagos

- **Separar huéspedes y cuenta** permite mover parte de una estadía de un cuarto o abrirles otra cuenta en la misma habitación. Recepción fija las dos tarifas a partir de la separación e indica manualmente el abono que pasa a la nueva hoja. El recibo y el movimiento de caja originales se conservan.
- La migración 029 añade el vínculo, los cambios de ocupación por noche y el traspaso interno. Respaldar la base con Atatau cerrado antes de actualizar. Se admite una separación por estadía con hoja conjunta y sin incorporaciones; las fechas y plazas quedan fijas después de la separación.
- Pasaron las 27 pruebas, TypeScript y compilación. Se comprobó el traslado de dos huéspedes de una estadía pagada, el rechazo de cruces y de abonos fuera de rango, la conservación de caja y la separación sin traslado en dormitorio y privada. Chrome verificó el traslado y la separación sin cambio de habitación, ambos con abono manual. Cambios incluidos en v1.27.0.

## 2026-12-21 — Corrección de llegadas marcadas No show

- El superadministrador puede revertir un No show cuando el grupo sí llegó. Se vuelven a comprobar las plazas originales antes de registrar la llegada, con salida registrada si ya pasó la fecha prevista. La reserva, las hojas y los abonos conservan sus identificadores; la auditoría guarda la marca original. Sin migración.
- Pasaron las 24 pruebas, TypeScript y compilación. En Chrome se comprobó la reversión desde el modal y que recepción solo puede consultar. Cambios incluidos en v1.27.0.

## 2026-12-18 — Acceso opcional por Radmin VPN

- Las administradoras pueden consultar y registrar movimientos desde casa con todos los permisos habituales de su rol. Ambos accesos usan la base de recepción.
- La configuración local de Windows autoriza las IP de los equipos y abre únicamente la dirección del adaptador de Radmin. El servidor verifica IP, Host y Origin. El README documenta el firewall, el túnel cifrado y el respaldo previo. No requiere migración.
- Pasaron 23 pruebas, TypeScript y compilación. En Chrome, usando una segunda dirección de loopback y una base temporal, se inició sesión como administradora y se registró un egreso de Caja Chica visible desde recepción. Cambios incluidos en v1.27.0. Queda pendiente activar la configuración y probarla desde las dos computadoras en la red real de Radmin.

## 2026-12-16 — Separación de hojas en grupos ya registrados

- Desde **Editar** en una reserva de grupo, recepción puede separar una hoja conjunta y distribuir la tarifa nocturna original y los consumos por cuarto. Se conservan la reserva, sus plazas y los comprobantes, abonos y devoluciones de los consumos.
- La distribución y su auditoría se guardan en la misma transacción. Si la hoja tiene abonos de hospedaje vigentes, la separación se bloquea hasta definir cómo conciliarlos. El cambio utiliza el esquema 028 y se aplica al confirmar desde el modal.
- Pasaron las 21 pruebas, TypeScript y la compilación. En Chrome, con base temporal y una cuenta de recepción, se verificó la separación con un consumo abonado y el pago posterior de un solo dormitorio. Cambios incluidos en v1.26.1.

## 2026-12-16 — Hojas por habitación para reservas de grupo

- Al crear un grupo, recepción puede elegir una hoja conjunta o una por habitación o dormitorio. Las hojas separadas tienen tarifas base, consumos, pagos y saldos por cuarto. El número y el titular de la reserva siguen siendo comunes.
- La migración 028 añade la configuración de la reserva y la relación entre hoja y cuarto. Respaldar la base con Atatau cerrado antes de actualizar recepción.
- Pasaron las 19 pruebas, TypeScript y la compilación. En Chrome, con una cuenta de recepción, se creó un grupo con dos hojas, se pagó solo el dormitorio y se verificaron los saldos al volver al modal. Cambios incluidos en v1.26.0.

## 2026-12-15 — No show automático

- Desde el día siguiente a la llegada en Bolivia, Atatau marca las reservas pendientes o confirmadas sin entrada registrada como **No show**. Se libera la estadía completa, incluidas las reservas de grupo, y se conserva su historial financiero.
- El nuevo filtro **No show** permite consultar estas reservas y el momento del registro. La migración 027 conserva las referencias a las reservas existentes. Respaldar los datos con la aplicación cerrada antes de actualizar recepción.
- Se verificaron en pruebas el cambio a medianoche y la liberación de todas las camas del grupo. En Chrome se revisaron el filtro, el detalle, el calendario y la exclusión de desayunos. Cambios incluidos en v1.25.0.

## 2026-12-15 — Filtros y páginas en Reservas

- La lista muestra diez reservas por página y filtros de estado que se combinan con la búsqueda. **Salidas** incluye las pendientes de hoy y las registradas.
- En pantallas estrechas, las filas se reorganizan para mostrar los datos y el botón **Editar** sin desplazamiento horizontal.
- Pasaron TypeScript y la compilación. En Chrome se comprobaron dos páginas de resultados, la búsqueda, los filtros y la apertura de **Editar** con anchos entre 320 y 1440 px.

## 2026-12-15 — Leyenda plegable del calendario

- La leyenda y las instrucciones quedan plegadas al abrir el calendario. Se consultan desde **Leyenda e instrucciones**.

## 2026-12-15 — Reversión y registro automático de salidas

- Recepción puede revertir una salida desde la reserva. Para una fecha de salida vencida, la reversión requiere ampliar la estadía y comprobar su disponibilidad. Los cobros permanecen registrados.
- Una estadía sin ampliar se cierra desde el día siguiente a la salida prevista. Atatau toma las 12:00 de Bolivia de la fecha prevista para asignar el turno y distingue esa fecha del momento de registro.
- La migración 026 crea el registro de salidas y reversiones. Respaldar los datos con la aplicación cerrada antes de instalar la actualización en recepción.
- Se verificaron la compilación, la prueba de salidas y los flujos de reversión e historial del turno en Chrome con una base temporal. Cambios incluidos en v1.24.0.

## 2026-12-15 — Tamaño de texto y contraste

- Se aumentó el tamaño base a 18 px con unidades relativas en botones, formularios, tablas, etiquetas y calendario. Se oscurecieron los textos secundarios y se hizo más visible la pestaña seleccionada y el foco del teclado.
- Se ajustaron el menú y los controles del calendario en pantallas estrechas para que las letras más grandes quepan. La entrega en recepción queda pendiente.
- Pasaron las 16 pruebas y la compilación. En Chrome se revisaron el calendario, Caja y la hoja de consumo en escritorio y móvil. Se comprobó por teclado un contraste mínimo de 4,5:1 en la pestaña de Caja Chica, activa e inactiva.

## 2026-12-09 — Ingresos y egresos de Caja Chica

- Después de registrar el fondo inicial, recepción y administración pueden registrar, corregir y anular movimientos manuales de efectivo en Bs. La caja conserva el saldo entre turnos, muestra ingresos y egresos acumulados y comparte el saldo disponible con los vueltos.
- La migración 025 conserva el historial de caja. Respaldar la carpeta de datos con Atatau cerrado antes de actualizar recepción.
- Pasaron las 16 pruebas, TypeScript y la compilación. En Chrome, con una base temporal y una cuenta de recepción, se verificaron los ingresos, egresos, el límite por saldo y la anulación. La instalación en recepción queda pendiente.

## 2026-12-07 — Corrección de servicios en la hoja de consumo

- Un servicio cargado por error se puede eliminar desde **Acciones**. La confirmación muestra el saldo resultante y registra el motivo. Un consumo del Pub devuelve sus unidades al inventario. Los abonos retenidos se deben resolver antes de eliminar el cargo.
- La hoja reúne **Editar**, **Abonar** y **Eliminar** en controles desplegables con iconos y texto. La edición de un servicio manual conserva los pagos y comprueba los valores originales para detectar cambios desde otra sesión.
- Se verificaron las 16 pruebas del backend, TypeScript y la compilación. En Chrome se probaron las acciones con una cuenta de recepción en escritorio y pantalla móvil, incluida la cancelación antes de eliminar y la actualización del saldo.

## 2026-12-07 — Cambio de cama después de la entrada

- Recepción puede cambiar de cama dentro del mismo dormitorio con las casillas del modal de reserva. La nueva cama se ocupa desde la noche local de hoy. Los grupos y los huéspedes incorporados conservan sus plazas, hojas y tarifas.
- La migración 024 guarda los cambios por plaza y fecha. Antes de actualizar una instalación, respaldar la carpeta de datos con la aplicación cerrada según el README.
- Pasaron las 16 pruebas, la revisión de TypeScript y la compilación. En Chrome se verificó con una cuenta de recepción el cambio después de la primera noche, el bloqueo de una cama con una reserva futura y la cama seleccionada al reabrir el modal.

## 2026-12-04 — Redondeo de cobros y vueltos en bolivianos

- Los pagos en USD y EUR permiten usar un equivalente acordado en bolivianos enteros, redondear el vuelto y redondear el cargo al cubrirlo completo. Se conserva la conversión de referencia y se descuenta el vuelto entregado de la caja elegida. Anular un cobro revierte también el ajuste del cargo.
- Migración 023. Respaldar la carpeta de datos antes de actualizar, según el README. Pasaron las 15 pruebas, TypeScript y la compilación. En Chrome se probó el cobro desde la hoja y la reserva con un equivalente acordado de Bs 220, un cargo redondeado a Bs 217 y Bs 3 de vuelto.

## 2026-12-04 — Redondeo a dólares enteros

- Al cobrar en USD se puede usar el importe exacto o elegir el entero superior o inferior. Al subir, se muestra el vuelto en Bs. Al bajar, se registra el equivalente recibido y se muestra cuánto queda pendiente. El backend comprueba la cotización y el importe redondeado.
- Validación con 15 pruebas de backend, TypeScript y compilación. Sin migración para este cambio.

## 2026-12-04 — Euro desde el BCB

- Tipos de cambio y los cobros en EUR consultan la tabla de otras monedas del BCB. Se usa la columna de bolivianos por euro a cuatro decimales y se muestra la fecha publicada. Si falla la consulta se conserva el último dato descargado. El respaldo manual se usa cuando todavía no hay datos del BCB.
- Migración 022. Respaldar la carpeta de datos antes de actualizar, como indica el README. Pasaron las 15 pruebas y la compilación. En Chrome con base temporal se verificó la consulta real del BCB y un cobro en euros desde la hoja y la reserva.

## 2026-12-04 — Caja Chica y cobros en euros

- Caja Chica acumula el fondo para vuelto entre turnos. Solo el superadministrador registra su fondo inicial y aportes. Los nuevos vueltos pueden salir de Caja Chica o del efectivo del turno. Los egresos históricos del Pub conservan su origen.
- La pantalla Tipos de cambio muestra el dólar y la cotización operativa del euro, que administración registra en Bs por EUR. La hoja y la reserva aceptan euros y guardan el importe recibido, la cotización aplicada y el vuelto. Caja muestra USD y EUR en pestañas distintas.
- Migración 021. Cerrar Atatau y respaldar su carpeta de datos antes de actualizar, como indica el README.
- Pasaron las 14 pruebas, TypeScript y la compilación. En Chrome con datos ficticios se verificaron la cotización, el pago en euros desde la hoja y la reserva, la pestaña Euros y el egreso en Caja Chica.

## 2026-12-04 — Cobros en dólares y cambio en bolivianos

- Recepción y administración pueden cobrar abonos y estadías en USD. Cada cobro conserva los dólares recibidos, la cotización aplicada, el equivalente, el vuelto en Bs y la caja de origen. La pestaña Dólares permite contar los billetes recibidos.
- Recepción y administración eligen si el vuelto completo sale del efectivo del turno activo o del saldo acumulado del Pub. El formulario muestra ambos saldos y sugiere una caja que pueda cubrirlo. Cada turno de recepción comienza en cero. Al confirmar se comprueban nuevamente el saldo y la cotización. La reserva, el abono y el movimiento de cambio se guardan juntos. Anular un cobro anula también el egreso de cambio. Los reembolsos de USD se registran en Bs.
- Migración 020. Antes de actualizar una instalación, cerrar Atatau y copiar la carpeta de datos como indica el README. La migración conserva las referencias e importes históricos y crea el registro de dólares por comprobante.
- Pasaron las 14 pruebas de backend, la verificación de TypeScript y la compilación. En Chrome con base temporal y cotización de prueba se verificaron el pago desde la hoja y la reserva, la pestaña Dólares y el egreso del Pub. Pendiente de publicación.

## 2026-11-27 — Legibilidad del calendario y los avisos

- La vista de 21 días permite leer los nombres en varias líneas. Las reservas que ocupan una o dos columnas aprovechan el ancho para el nombre y ubican las acciones debajo. Se aumenta el tamaño de la leyenda.
- Los avisos de formulario tienen más contraste y tamaño. El desglose de tarjeta muestra en filas el total a cobrar, el importe en caja y la comisión del 5 %.
- Validación con `npm test` (13 pruebas), `npm run check`, `npm run build` y revisión en navegador con una base temporal. Se comprobaron los tres rangos, las acciones de reserva, hoja y extensión, y el desglose de un cobro ficticio. Pendiente de una próxima publicación. Sin migraciones.

## 2026-11-20 — v1.18.1

- Caja Pub admite ingresos manuales. Se registran en el turno activo y suman al acumulado. Las ventas de inventario siguen ingresando automáticamente. La tarjeta del acumulado aparece solo en Caja Pub.
- Validación con pruebas de API, comprobación visual y paquete Windows. Se comprobó el alta, el saldo, la separación de Caja Chica y la anulación del ingreso. No requiere migraciones. Pendiente en recepción, actualizar desde el ZIP.

## 2026-11-20 — v1.18.0

- Caja muestra una tarjeta con el saldo acumulado de Caja Pub, con efectivo y transferencias por separado. La tabla del Pub vuelve a mostrar el turno activo de la persona conectada, con ingresos, egresos y neto propios.
- La tarjeta usa todas las operaciones vigentes del Pub y se refresca al registrar, corregir o anular movimientos, al volver a la ventana y cada 30 segundos mientras Caja está abierta.
- Validación con las pruebas del proyecto, revisión visual con datos ficticios y verificación del ZIP de Windows. La prueba de API cubre movimientos de distintos turnos, un egreso, su anulación y el detalle limitado al turno propio. No requiere migración. Pendiente en recepción, actualizar la aplicación con el ZIP.

## 2026-11-20 — v1.17.0

- Caja Pub acumula sus ingresos y egresos entre turnos, con saldo separado para efectivo y transferencias. Se reutiliza el libro de caja y se mantiene la auditoría de cada movimiento.
- Atatau.exe abre el navegador y queda junto al reloj. El menú del icono permite abrir recepción o cerrar el servidor. El símbolo del logo adjunto se añade al ejecutable, área de notificación, inicio de sesión, menú y pestaña web.
- Validación con los comandos del proyecto y el iniciador extraído del ZIP usando una base temporal. No requiere migración. Pendiente en recepción, reemplazar la carpeta de la versión anterior por el paquete nuevo.

## 2026-11-19 — v1.16.0: Atatau.exe sin consola

- El paquete Windows incluye Atatau.exe. Un doble clic inicia el servidor oculto y abre recepción en el navegador; su ventana ofrece Abrir recepción y Cerrar Atatau. Se puede minimizar y la X cierra el servidor propio de forma ordenada. No necesita CMD ni PowerShell para operar.
- Se mantiene la ubicación de datos, los permisos, el calendario y el pago completo. No añade Electron ni dependencias npm. Se usa .NET Framework de Windows y se identifica el ejecutable con la versión de VERSION.txt.
- El iniciador evita duplicados, detecta una instancia compatible ya abierta y solo detiene el Node que él inició. El cierre usa una tubería privada y el backend guarda sus datos antes de salir; el cierre de la tubería también lo detiene. No se añade una ruta HTTP de apagado.
- Validación: npm test (13 pruebas), npm run check y compilación del paquete. La prueba nueva comprueba inicio y cierre por tubería, persistencia de caja, continuidad del turno e integridad de SQLite con datos ficticios temporales. Se revisa la ventana nativa y el funcionamiento de Atatau.exe extraído del ZIP con ATATAU_DB temporal. No se toca producción.
- Sin migraciones nuevas. Pendiente: actualizar recepción desde el ZIP, crear opcionalmente un acceso directo a Atatau.exe y conservar el respaldo habitual de la carpeta de datos. El CMD anterior queda disponible para diagnóstico.

## 2026-11-18 — v1.15.1: restaurar modificaciones de recepción

- Se corrigió la interpretación de permisos de v1.15.0: recepción y administración pueden crear, actualizar fechas/hora, modificar, cancelar y reactivar reservas, tanto en formulario como desde el calendario. Cancelar oculta la reserva del calendario y libera la disponibilidad sin borrar su historial. Recepción no dispone de borrado definitivo.
- Se quitaron también los bloqueos de corrección/anulación de caja y abonos, ajuste de tarifas y corrección de consumos. Las anulaciones conservan registros y auditoría. Se mantienen los controles de disponibilidad, coherencia de pagos y permisos de gestión de usuarios/configuración.
- Pasaron npm test (12 pruebas), npm run check y npm run build. Una nueva prueba recorre edición de fechas y hora, cancelación, reactivación, cruces, conservación de huéspedes/hojas y corrección de caja/abonos con cuentas de recepción y administración. Se usa SQLite en memoria; producción no se toca. La comprobación visual y el ZIP se verifican con una base temporal.
- Versión identificada por VERSION.txt, etiqueta v1.15.1 y ZIP de Windows. No requiere migraciones ni dependencias nuevas. Pendiente: actualizar la instalación personal desde el paquete corregido.

## 2026-11-18 — Versión v1.15.0 para Windows

- Integra el calendario compacto, la ubicación de hospedaje en Caja, las correcciones/anulaciones exclusivas del superadministrador y Pagar estadía completa desde reserva y hoja.
- Se identifica con la etiqueta Git v1.15.0, el ZIP Hostel-Atatau-Windows-x64-v1.15.0.zip y VERSION.txt dentro del paquete. Se mantiene la aplicación local con Node.js incluido y la base existente fuera del ZIP.
- Validación de entrega: npm test, npm run check, compilación del empaquetador y prueba de arranque del ZIP con una base temporal. Esta entrega no añade migraciones; antes de actualizar recepción, detener Atatau y respaldar la carpeta de datos.
- Pendiente después de publicar: descargar, extraer y abrir esta versión en la instalación personal. Los registros reales de prueba no se borran durante la actualización.

## 2026-11-18 — Pagar estadía completa desde reserva y hoja

- Se añadió Pagar estadía completa a las hojas conjuntas e individuales, con importe precargado, noches, medio de pago y confirmación. Suma únicamente hospedaje pendiente y descuenta lo abonado; los consumos siguen separados. La cuenta individual paga solo sus propias noches.
- Crear o abrir una reserva ofrece el pago completo de todas sus hojas, sin obligar a registrar llegada. Se conserva el cobro al entrar y se puede Registrar salida y pagar estadía en un paso. Recepción dispone de estas operaciones diarias sin permiso de corrección.
- Se reutilizó el recibo agrupado: cada noche recibe su parte, Caja registra un solo movimiento y tarjeta calcula una sola comisión. A/C CAMILO conserva su tratamiento de estimado. Las correcciones autorizadas no trasladan dinero a otras hojas.
- Pasaron npm test (11 pruebas), npm run check y npm run build. La prueba nueva cubre pago anticipado, saldo parcial anterior, cuentas individuales, servicios separados, duplicados, importes desactualizados, comisión, corrección por rol, salida con pago atómica y Camilo. En navegador con cuenta de recepción se verificó la suma de tres noches, el descuento de un abono anterior, el pago desde la hoja y el alta de una reserva futura pagada sin llegada y la salida con pago completo en un paso. Se usó exclusivamente una base temporal con ATATAU_DB; producción no se modificó.
- No requiere migración ni dependencias nuevas. Pendiente: actualizar la instalación personal de recepción.

## 2026-11-18 — Calendario compacto, ubicación en Caja y correcciones protegidas

- Se retiró el encabezado grande de Calendario y se trasladó Nueva reserva a los filtros para ampliar el espacio de resumen y cuadrícula. Se redujeron ligeramente letras, columnas, fechas y filas; cuartos y camas conservan contraste y negrita. La vista abre con 14 días y permite 7, 14 o 21. Ampliar mantiene la opción de ocultar el resumen.
- Una reserva pendiente con llegada anterior a hoy en Bolivia y sin entrada registrada se muestra en verde claro, con texto Sin llegada. El indicador no cambia su estado ni libera automáticamente disponibilidad; una confirmación o entrada elimina ese indicador.
- Caja muestra los lugares de la reserva: privada o dormitorio/cama, también en reembolsos y A/C CAMILO. Grupos y traslados reúnen sus lugares sin duplicados. Los registros sin reserva no inventan una ubicación. Abrir hoja permite revisar los cobros y vuelve a cargar Caja tras corregirlos.
- Recepción y administración conservan altas, confirmación, entradas, salidas, ampliaciones, traslados, cobros y devoluciones. La API y la interfaz reservan al superadministrador la edición general/cancelación/reactivación de reservas, ajustes de tarifa y correcciones/anulaciones de cargos y abonos. La ruta de operación diaria reconstruye los datos persistidos dentro de la transacción y solo aplica la transición y sus cobros.
- El superadministrador puede editar movimientos manuales activos desde Caja y anularlos. Una corrección conserva turno/autor y deja auditoría. Los cobros automáticos se corrigen en la hoja; la anulación de A/C CAMILO retira su importe del estimado sin borrar historial.
- Pasaron npm test (10 pruebas), npm run check, npm run build y git diff --check. Se cubrieron denegaciones para recepción y administración, protección frente a campos adicionales en operaciones diarias, conservación de turnos/autores y ubicación de privadas, grupos, camas y reembolsos. Revisión visual en 1366×768 y 390×844, sin desborde de página, con base ficticia temporal indicada por ATATAU_DB. Se comprobó llegada desde recepción, bloqueo de correcciones y actualización del estimado al anular Camilo como superadministrador. El detector de diseño señaló tres bordes existentes fuera de los ajustes realizados; no se rediseñaron esas superficies.
- No cambia el esquema ni necesita migración. No se tocó la base real. Pendiente: identificar por número las reservas de prueba de A/C CAMILO en recepción y anular sus abonos/cancelar sus reservas desde el superadministrador; actualizar la instalación personal. No se añadió borrado físico ni limpieza masiva, para conservar hojas, auditoría y demás historial.

## 2026-11-17 — A/C CAMILO y alerta de saldo en calendario

- A/C CAMILO se puede elegir al registrar el hospedaje de entrada. El importe en Bs escrito por recepción cubre el hospedaje del huésped y aparece en fucsia en el calendario. La hoja muestra la cobertura del intermediario sin deuda por ese importe. Los cargos adicionales mantienen su saldo y cobro habituales.
- Caja Chica incorpora A/C CAMILO para todos los roles, con estimado y detalle mensual por fecha de registro del importe. Es un estimado bruto en Bs: no convierte los dólares cobrados en la plataforma ni descuenta liquidaciones recibidas. Estos registros no suman ingresos al efectivo ni a transferencias. Se pueden corregir o anular según los permisos existentes; no generan reembolsos de dinero que no entró al hotel.
- El icono de la hoja en el calendario se pinta rojo y anuncia el saldo pendiente cuando cualquier hoja de la reserva tiene deuda. El cálculo comparte las reglas del detalle y contempla cuentas individuales, servicios, abonos, devoluciones y anulaciones.
- La migración 019 conserva aplicaciones de cobros, turnos, anulaciones y reembolsos al ampliar los medios de hospedaje. Detener Atatau y respaldar toda la carpeta de datos antes de actualizar recepción.
- Pasaron `npm test`, `npm run check` y `npm run build`. Las pruebas cubren cobertura individual exacta en centavos, separación de Caja, estimado mensual, permisos, consumos adicionales, pagos, devoluciones y anulación de Camilo. Se verificaron en navegador el formulario de entrada, la hoja y el calendario con datos ficticios en una base temporal mediante `ATATAU_DB`.
- Pendiente: actualizar la instalación de recepción. La conciliación de las transferencias mensuales de Camilo queda fuera del estimado solicitado.

## 2026-11-17 — Lectura del calendario y corrección de consumos del Pub

- Se ampliaron fechas, columnas, filas, nombres de habitación y texto de reservas para facilitar la lectura en recepción. Se reforzó el contraste y se mantuvo el desplazamiento de la cuadrícula y sus encabezados fijos.
- Todos los roles pueden quitar un consumo vinculado al Pub desde la hoja, indicando el motivo. La operación devuelve las unidades al stock y conserva la venta anulada, el movimiento compensatorio y la auditoría. Los abonos retenidos bloquean la anulación hasta su devolución completa o anulación administrativa.
- La migración 018 añade la marca de anulación sin borrar cargos históricos. Antes de actualizar recepción, detener Atatau y respaldar toda la carpeta de datos.
- Pasaron `npm test`, `npm run check` y `npm run build`. Las pruebas cubren pertenencia a la hoja, autenticación, abonos vigentes, reposición de stock, repetición y bloqueo de nuevos abonos al cargo anulado. Se comprobó el flujo con datos ficticios en navegador y una base temporal indicada mediante `ATATAU_DB`.
- La definición de A/C CAMILO se resolvió en la entrada posterior de esta misma fecha. Queda pendiente actualizar la instalación de recepción.

## 2026-11-16 — Acciones de modales y ventas del Pub

- Los modales comparten botones, etiquetas y controles más grandes y con mayor contraste. **Configuración → Equipo de Atatau → Nuevo usuario** abre un formulario modal con confirmación visible al guardar.
- El Pub muestra precio por unidad, subtotal y existencias restantes. **Cargar a huésped** abre la venta a cuenta y registra el cargo y la salida de stock en la misma transacción. El historial muestra el precio por unidad y el subtotal de cada venta.
- El lápiz edita productos y categorías. El basurero pide confirmación y la migración 017 conserva los movimientos y cargos de los productos retirados. Respaldar la carpeta de datos con Atatau detenido antes de actualizar recepción.
- Pasaron `npm test`, `npm run check` y `npm run build`. Se comprobó la migración con una base de la versión anterior y en Chrome se probaron la creación de usuario, la venta por unidades, el cargo a un huésped desde recepción y la gestión de productos y categorías. Queda pendiente actualizar la instalación de recepción.

## 2026-11-16 — Egresos de Caja para recepción

- Todos los roles pueden registrar compras y otros egresos del día en **Caja → Mi turno**, tanto en Caja Chica como en Caja Pub. Cada movimiento se guarda con su turno, autor y medio de pago. Administración conserva el permiso de anular movimientos manuales.
- Pasaron `npm test`, `npm run check` y `npm run build`. En Chrome con datos ficticios se registraron un egreso en efectivo como primer movimiento del turno y otro con tarjeta en Caja Pub. Queda pendiente actualizar la instalación de recepción.

## 2026-11-16 — Calendario ampliable

- Se redujeron los espacios del encabezado para mostrar más filas. El botón **Ampliar** oculta el resumen inicial y **Ver resumen** lo recupera. Se usan los mismos filtros, fechas y cuadrícula en ambas vistas para conservar la búsqueda y la posición cuando el espacio lo permite.
- Pasaron `npm test`, `npm run check` y `npm run build`. En Chrome con datos ficticios se comprobó el cambio de vista con teclado, las dimensiones en escritorio y móvil y el desplazamiento independiente de los modales. Queda pendiente actualizar la instalación de recepción.

## 2026-11-16 — Diseño de recepción y reporte de desayunos

- Las referencias visuales se aplicaron a la navegación, encabezados, tarjetas de PAX, plazas, llegadas y salidas, controles, tablas y formularios compartidos. Las tarjetas del calendario siguen abriendo sus detalles. La cuadrícula conserva la disponibilidad, sus reservas y el resaltado de hoy.
- Desayunos comparte el diseño de las tarjetas y agrupa los controles de fecha. El reporte muestra los dos totales existentes y la habitación, la persona, la reserva y el estado.
- Pasaron `npm test`, `npm run check` y `npm run build`. En Chrome con datos ficticios se comprobaron los conteos, el cambio de fecha, la vista móvil, los permisos de navegación y el resaltado del día actual. Queda pendiente actualizar la instalación de recepción.

## 2026-11-16 — Desplazamiento del calendario y de los modales

- El calendario ocupa el espacio disponible. Las filas y fechas se recorren dentro de la cuadrícula con rueda, barra o teclado. El encabezado de fechas y la columna de habitaciones permanecen visibles. En ventanas muy pequeñas la página puede desplazarse para mantener accesibles los controles y las filas.
- Se corrigió el desborde de las etiquetas de disponibilidad para lectores de pantalla. Los modales tienen desplazamiento propio y conservan la posición del fondo, incluso al alcanzar el final del formulario.
- En Chrome con una base temporal se probaron el desplazamiento horizontal y vertical, el teclado y la conservación de la posición al cerrar modales cortos y largos. Queda pendiente actualizar la instalación de recepción.

## 2026-11-16 — Entrada directa en un paso

- Se retiraron del inicio los paneles **En la agenda de hoy** y **Entre turnos**. El acceso desde los contadores de llegadas y salidas, y desde Novedades, se conserva.
- Una reserva nueva del canal directo con entrada en la fecha actual de Bolivia registra la llegada al guardarse como confirmada. El cobro es opcional y se guarda en la misma transacción. El formulario permite guardar como pendiente si el huésped aún no llegó.
- Pasaron `npm test`, `npm run check` y `npm run build`. En Chrome se comprobó el acceso a llegadas y el registro de entrada y cobro por QR con datos ficticios. Queda pendiente actualizar la instalación de recepción.

## 2026-11-16 — Abonos y reembolsos en la hoja de consumo

- Recepción, administración y superadministración pueden editar abonos activos sin reembolsos y registrar devoluciones parciales o totales. Cambiar solo el medio de pago conserva el turno, el responsable original y las partidas aplicadas. Auditoría registra quién hizo la corrección.
- La hoja usa letra más grande y mayor contraste. **Registrar abono**, **Editar abono** y **Reembolsar** abren formularios con el importe, el medio de pago y el saldo pertinente. Los nuevos abonos requieren elegir explícitamente el medio de pago.
- Pasaron `npm test`, `npm run check` y `npm run build`. En Chrome se comprobó con una cuenta ficticia de recepción el registro, la corrección de efectivo a QR y el reembolso parcial en escritorio y móvil. Queda pendiente actualizar la instalación de recepción.

## 2026-11-14 — Cambio de contraseña y visibilidad al iniciar sesión

- Solo el superadministrador puede cambiar contraseñas desde Equipo de Atatau. El cambio revoca las sesiones de la cuenta y registra la operación sin guardar la contraseña ni su hash en la auditoría.
- El inicio de sesión muestra un botón para revelar u ocultar la contraseña escrita. La contraseña comienza oculta.
- Pasaron `npm test`, `npm run check` y `npm run build`. En Chrome con datos ficticios se verificaron el botón por teclado en pantalla móvil, la confirmación de contraseña y la visibilidad del permiso por rol. Queda pendiente actualizar la instalación de recepción.

## 2026-11-13 — Turnos de caja independientes de la sesión

- Abrir la aplicación, volver a iniciar sesión y consultar Caja ya no crean turnos. El primer movimiento de caja usa las horas programadas y registra el turno en la misma transacción. Los cambios de horario no reabren turnos cerrados ni generan un turno programado que se superponga a uno anterior.
- Las operaciones fuera de horario se agrupan por persona y día de Bolivia. El historial omite los registros vacíos y conserva todos los movimientos y sus turnos previos.
- Pasaron `npm test`, `npm run check` y `npm run build`. Las pruebas con datos ficticios cubren reconexión, cambio de horario, medianoche, consulta sin escritura e historial. En Chrome se registró un ingreso y se comprobó que al volver a entrar se conserva el mismo turno y movimiento. Queda pendiente actualizar la instalación de recepción.

## 2026-11-13 — Catálogo de venta del Pub y egresos en Caja

- El Pub muestra tarjetas con fotos, precios y alertas de stock. Los formularios de producto, venta y ajuste de stock se abren en modales. La migración 016 guarda las fotos JPEG en SQLite y agrega un umbral configurable por producto. Respaldar la carpeta de datos con Atatau detenido antes de aplicar la migración en recepción.
- **A cuenta del huésped** descuenta stock y crea un cargo en la hoja en una sola transacción. Los abonos y devoluciones de ese cargo se contabilizan en Caja Pub.
- Caja abre modales para ingresos, egresos y anulaciones. La vista **Egresos** destaca el importe y los movimientos vigentes del período.
- Validado con `npm test`, `npm run check` y `npm run build`. En Chrome con datos ficticios se comprobó la foto, la venta a cuenta, el aviso de stock, el abono QR y el registro modal de egresos. Queda pendiente aplicar la migración en recepción.

## 2026-11-13 — Traslados, tarifas y escaneo desde recepción

- La migración 015 conserva las noches del cuarto anterior y registra la ocupación del destino por fecha. El traslado y la extensión mantienen la misma reserva y hojas. Disponible para reservas de un solo cuarto sin incorporaciones. Respaldar la carpeta de datos con Atatau detenido antes de aplicar la migración.
- La hoja de consumo permite ajustar la tarifa por noche de un rango con auditoría y conserva los abonos. Si la tarifa queda por debajo del importe abonado, la operación se revierte.
- El formulario de reserva permite escanear mediante Windows WIA y revisar o descargar un JPEG. La captura se mantiene como vista previa hasta cerrar el formulario. Validado el aviso cuando Windows no detecta un dispositivo. Queda pendiente probar una captura con la HP Smart Tank 580 conectada.
- Validado con `npm test`, `npm run check` y `npm run build`. En Chrome con datos ficticios se revisaron el traslado, la extensión a otro cuarto, el ajuste en la misma hoja y el formulario en escritorio y móvil.

## 2026-11-13 — Ampliar huéspedes durante una estadía

- Recepción puede incorporar a un huésped con plaza libre en un cuarto de la reserva. El calendario y los desayunos usan su fecha de incorporación. La tarifa adicional puede ser cero y se aplica desde esa noche. La hoja conjunta se conserva, o se crea una hoja individual según la modalidad original.
- La migración 014 añade fecha, plaza y tarifa a los huéspedes incorporados. Conserva los importes y abonos anteriores. Respaldar la carpeta de datos con Atatau detenido antes de aplicar la migración en recepción.
- Validado con `npm test`, `npm run check` y `npm run build`. En Chrome con datos ficticios se revisó la incorporación por teclado, el formulario en móvil y escritorio, el calendario y el estado de dormitorio lleno.

## 2026-11-12 — Reservas de grupo con una hoja de consumo

- **Nueva reserva → Reserva de grupo** permite combinar privadas y camas de distintos dormitorios bajo el mismo encargado y las mismas fechas. El formulario muestra las plazas libres y el total de personas, noches, hospedaje, adelanto y saldo. Desde el calendario, cada cuarto abre la misma hoja.
- La migración 013 conserva las reservas anteriores y registra la distribución por cuarto. El adelanto inicial se guarda con la reserva y cada pago genera un movimiento de Caja Chica. La hoja permite registrar adelantos adicionales y conserva cobros y reembolsos. Antes de actualizar una instalación, respalda toda la carpeta de datos con Atatau detenido.
- Validado con `npm test`, `npm run check` y `npm run build`. Se comprobó en Chrome con datos ficticios y cuenta de recepción el flujo de escritorio y móvil, el bloqueo de una cama ocupada y el acceso a la hoja por cuarto. Queda pendiente aplicar la migración en la instalación de recepción.

## 2026-11-12 — Categorías del Pub y borradores de Novedades

- Administración puede crear, renombrar y eliminar categorías del Pub. El catálogo se filtra por categoría y permite consultar **Sin categoría**. La migración 012 conserva el stock y el historial al eliminar una categoría o actualizar productos existentes.
- Novedades conserva el borrador, las referencias y la respuesta al navegar por Atatau durante la sesión. Se ajustó la altura de la conversación para acercar el campo de redacción.
- Pasaron `npm test`, `npm run check` y `npm run build`. En Chrome con datos ficticios se verificó la gestión de categorías y el envío de un borrador después de cambiar de sección.

## 2026-11-12 — Devoluciones habilitadas para recepción

- Recepción puede registrar devoluciones parciales o totales de abonos y cobros de estadía. La hoja conserva importe, fecha, motivo y responsable. Caja Chica registra el egreso por el medio original en el turno de la persona que hizo la devolución.
- Pasaron `npm test`, `npm run check` y `npm run build`. Se verificaron ambos tipos de devolución en la API y el registro desde una cuenta de recepción en Chrome con datos ficticios.

## 2026-11-12 — Lectura y operación de la hoja de consumo

- El saldo, los abonos y el total aparecen junto a los datos de la reserva. Los responsables de la estadía se pueden desplegar y los cobros de estadía y reembolsos tienen acceso desde el detalle de cargos.
- Se agregó el filtro **Con saldo** y se acercaron los formularios de servicio y abono al listado. En móvil, cada cargo muestra los importes y acciones en filas sin desplazamiento lateral.
- Pasaron `npm test`, `npm run check` y `npm run build`. En Chrome se comprobaron el filtro, el alta de servicio, el abono desde un móvil simulado, el historial con teclado y el reembolso con datos ficticios. Se revisaron anchos de 320, 390, 768 y 1440 px.

## 2026-11-11 — Detalle de agenda y acceso a hojas desde el calendario

- Las cuatro tarjetas del resumen abren modales con sus datos. Las listas de reservas muestran nombres, PAX, habitación, fechas y estado. La disponibilidad muestra las habitaciones y camas libres.
- Las llegadas de hoy por confirmar aparecen en el contador, su modal y la agenda. Su bloque transparente muestra la etiqueta «Pend.».
- El icono de recibo abre una hoja existente desde el calendario. Cuando hay varias hojas individuales, permite elegir la persona.
- Pasaron `npm test`, `npm run check` y `npm run build`. En Chrome con una base temporal se verificaron los cuatro modales, la llegada pendiente transparente y el acceso a hojas conjuntas e individuales.

## 2026-11-11 — Cuentas de pago, horarios y reembolsos

- Cada caja ofrece **Efectivo** y **Transferencia**. Los abonos y cobros rápidos entran según el medio elegido. Transferencia incluye QR, tarjeta, transferencia y otros medios.
- Administración ajusta turnos en un calendario semanal. El horario se repite hasta editarlo, admite turnos nocturnos y conserva la instancia del turno al cerrar sesión y volver a entrar. Fuera del horario se usa el tramo disponible del día. El historial anterior se conserva.
- El cobro rápido muestra al responsable en el comprobante y en las partidas de hospedaje. Administración puede registrar reembolsos parciales o totales con motivo. El egreso va a Caja Chica por el medio original y ajusta el importe abonado de la hoja. Las devoluciones de cobros agrupados se aplican desde las últimas partidas.
- La migración 011 agrega horarios y reembolsos. Respaldar la carpeta de datos antes de actualizar. Pasaron `npm test`, `npm run check` y `npm run build`. Con una base temporal en Chrome se comprobaron el arrastre, cambio de hora, cobro rápido con responsable y reembolso parcial reflejado en Transferencia.

## 2026-11-10 — Separación de Caja Chica y Caja Pub

- Los cobros de hospedaje y abonos de las hojas se registran en Caja Chica. Caja Pub recibe ingresos nuevos solo desde las ventas del inventario y admite sus propios egresos administrativos. Los ingresos manuales anteriores de Caja Pub quedan identificados como históricos.
- La versión 1.7.0 incluye esta regla, las pestañas de habitaciones, el resumen por medio de pago y el calendario con dos días previos a hoy. Se reutiliza el esquema existente.
- Pasaron `npm test`, `npm run check` y `npm run build`. Con el ZIP de Windows y una base temporal se comprobó que los abonos por QR y tarjeta se ven en Caja Chica y que la venta y el egreso del Pub se ven en Caja Pub.

## 2026-11-10 — Pestañas de habitaciones, efectivo y calendario

- Hojas de consumo usa pestañas por habitación dentro de privadas y dormitorios. La vista de todas conserva los filtros de huésped, reserva y mes.
- El neto físico de cada caja se calcula solo con efectivo. Se muestran ingresos por QR, tarjeta, transferencia y otros medios, al importe base. Los egresos tienen etiqueta, importe negativo y filtro propio. Los cobros de hojas y ventas Pub siguen entrando automáticamente al registro correspondiente.
- El calendario abre dos días antes de hoy y el botón **Hoy** restablece esa vista. La columna de hoy sigue resaltada. Se agregó búsqueda por nombre o número y encabezados con mayor contraste para privadas y dormitorios.
- Pasaron `npm test`, `npm run check` y `npm run build`. En Chrome se verificaron las pestañas, el buscador, el día inicial, los egresos y el neto de efectivo con abonos de hoja por QR y tarjeta. Se usó una base temporal y el esquema existente.

## 2026-11-10 — Responsables de estadía y mejoras visuales

- El calendario muestra iniciales de la etapa actual. La reserva y la hoja muestran por separado a quien creó la reserva, registró la entrada y registró la salida. Se reutiliza la auditoría para las salidas y los nombres históricos, con la identidad del superadministrador protegida según el rol.
- Las hojas destacan el saldo y distinguen el registro del consumo y sus abonos. La ventana del dólar separa cotización, vigencia y fecha de consulta.
- La versión 1.6.0 incluye los cambios de esta fecha. Antes de actualizar desde 1.5.0, respaldar la carpeta de datos. Las salidas previas a la auditoría pueden quedar sin responsable.
- Pasaron `npm test`, `npm run check` y `npm run build`. El ZIP arrancó con una base ficticia de 1.5.0 y conservó sus reservas y hojas. En Chrome se comprobaron las tres etapas con usuarios distintos, el saldo tras un abono parcial y la consulta al BCB.

## 2026-11-10 — Conversión de tarifas con el dólar oficial del BCB

- Al activar la conversión de USD a Bs se reutiliza la consulta de **Dólar BCB**. Si falla la actualización, el dato oficial guardado se usa mientras esté vigente en hora de Bolivia. Cuando falta un dato vigente, se muestra y aplica el respaldo administrativo si existe.
- Se verificaron la vigencia, el caché, el respaldo y el caso sin cotización en las pruebas de API. Pasaron `npm test`, `npm run check` y `npm run build`. En Chrome se probaron el cálculo con una respuesta del BCB simulada, el guardado de la tarifa de una reserva y el aviso al pasar al respaldo. Se reutiliza el esquema existente.

## 2026-11-10 — Turnos, conversión de tarifas, consumos y auditoría

- Cada sesión abre un turno con Bs 0. La migración 010 relaciona movimientos manuales, cobros de huéspedes y ventas Pub con su turno. Recepción ve sus turnos y administración puede consultar los del equipo. Las anulaciones conservan el movimiento original y su auditoría.
- Administración fija el tipo de cambio de hospedaje. La conversión muestra el resultado y permite cargarlo en la tarifa de la reserva, extensión o talonario, con redondeo al centavo.
- Las hojas se filtran por habitación, nombre o número de reserva y mes de estadía, servicio o abono. El subrayado rojo indica saldo pendiente y se actualiza con los abonos.
- El visor administrativo registra reservas, llegadas, salidas, traslados, cancelaciones, hojas y caja con usuario, hora y valores anteriores y nuevos. Las operaciones nuevas guardan su auditoría dentro de la misma transacción.
- Se comprobaron migraciones, permisos, separación de turnos, cobros agrupados, historial de reservas y cambios de saldo con pruebas HTTP. Pasaron `npm test`, `npm run check` y `npm run build`. En Chrome, con una base temporal, se verificaron el cambio de USD 20 a Bs 140, los filtros, el subrayado antes y después del pago, la vista de auditoría y el inicio de otro usuario con saldo cero.
- Antes de aplicar la migración en recepción, detener la aplicación y respaldar la carpeta de datos completa. Los movimientos anteriores siguen en el cuaderno por fecha y la auditoría antigua conserva los datos disponibles. Queda pendiente el conteo físico para arqueo.

## 2026-11-09 — Consulta del dólar oficial

- **Dólar BCB** consulta el indicador oficial publicado por el Banco Central de Bolivia y muestra la vigencia y la hora de consulta. La migración 009 conserva la última cotización válida para cuando falte internet o la fuente no responda.
- La consulta se hace bajo demanda con un tiempo de espera limitado. Tiene fines informativos y los cobros siguen en bolivianos.
- Pasaron las pruebas de API, la revisión de tipos y la compilación. Se verificó el inicio de sesión, la migración de una copia ficticia de v1.4.0 y la consulta real al BCB desde el paquete de Windows. Queda pendiente la revisión visual en navegador.

## 2026-11-09 — Extender estadías con su propia tarifa

- El calendario permite agregar noches al inicio o al final de una reserva activa. La extensión muestra la tarifa normal sugerida, el cargo adicional y el saldo. Las fechas originales conservan su tarifa y sus pagos.
- La migración 008 guarda la tarifa acordada para las noches adicionales. La hoja de consumo, el cobro de estadía y los indicadores de pago del calendario usan la tarifa de cada noche.
- La extensión comprueba disponibilidad y fechas esperadas dentro de la transacción. Una edición del mismo número de noches conserva el orden de las tarifas al mover fechas y valida los abonos existentes.
- Pasaron las pruebas HTTP, la revisión de tipos y la compilación. Se probó el ZIP con una copia ficticia de v1.3.0 y se verificaron el acceso y el historial después de migrar.

## 2026-11-09 — Hojas por mes, alojamiento y encargado

- Las hojas se listan por mes de llegada o de abono en dos grupos, habitaciones privadas y dormitorios. Las reservas pendientes nuevas generan sus hojas cuando se confirman o cuando se registra un adelanto.
- Los adelantos se registran en la reserva pendiente y se guardan junto con sus hojas en una transacción. El saldo esperado evita duplicarlos al repetir una solicitud.
- La migración 007 agrega el nombre opcional del encargado de una cuenta conjunta. Se conservan las hojas individuales y el historial existente.
- Pasaron las pruebas HTTP, la revisión de tipos y la compilación. Se verificó el ZIP con una copia ficticia de v1.2.0, incluido el inicio de sesión y la consulta del historial.

## 2026-11-09 — Cobro de estadía y corrección de abonos

- Recepción puede confirmar una reserva pendiente y registrar llegada con el saldo completo del hospedaje. Si ya hubo adelantos, cobra el saldo restante. La llegada, el cobro y sus aplicaciones se guardan en la misma transacción.
- La migración 006 agrupa las aplicaciones del cobro en un solo comprobante en las hojas y en un solo ingreso en Caja Chica. Las noches siguen mostrando su saldo y la comisión de tarjeta se calcula una vez por cobro.
- El superadministrador puede editar abonos activos por importe, fecha y medio de pago. El registro reemplazado queda anulado en el historial. Al anular un cobro de estadía se revierten todas sus aplicaciones.
- Pasaron las pruebas HTTP, la revisión de tipos y la compilación. El ZIP de Windows migró una base ficticia de v1.1.0 y conservó el acceso y el historial.

## 2026-11-09 — Jerarquía, habitaciones y cajas separadas

- Las cuentas y novedades del superadministrador solo son visibles para ese rol. Las reservas y movimientos compartidos conservan sus efectos y protegen la identidad de quien actuó. Administración puede gestionar recepción y editar su propio perfil.
- Se puede editar el nombre y la capacidad de las habitaciones. Al reducir un dormitorio se retiran camas sin compromisos actuales o futuros y se conservan las asignaciones históricas.
- La migración 005 habilita el retiro de camas y asigna los movimientos manuales anteriores a Caja Chica. Los abonos de huéspedes van a Caja Chica y las ventas de Inventario Pub van a Caja Pub. El neto mensual descuenta los egresos de cada caja.
- El ZIP actualiza la aplicación usando la base de la cuenta de Windows. El README explica cómo respaldar y actualizar en la PC de recepción.
- Pasaron las pruebas HTTP, la revisión de tipos y la compilación. El ZIP se probó con una base ficticia de v1.0.1 y conservó el acceso y los movimientos al migrar.

## 2026-11-09 — Inicio del paquete de Windows

- El ZIP usa separadores estándar para facilitar la extracción. El iniciador busca los archivos respecto de su propia ubicación y explica cómo extraer el paquete si faltan.

## 2026-11-09 — Paquete portátil para Windows

- Se añadió un ZIP para Windows x64 con Node.js, SQLite integrado, dependencias de producción y la interfaz compilada. `Iniciar-Atatau.cmd` abre la aplicación local y guarda los datos en la carpeta de la cuenta de Windows.
- El script de empaquetado verifica la suma SHA-256 de Node.js. El paquete parte sin datos personales ni credenciales. Se documentaron el traslado de una base existente, el respaldo y los límites de almacenamiento.
- Pasaron `npm test`, `npm run check` y la compilación del paquete. Se hizo una prueba de capacidad con 1.000 reservas ficticias en memoria.

## 2026-11-09 — Navegación y comisión de tarjeta

- La barra superior queda visible al desplazarse. El menú agrupa módulos por área y distingue el módulo activo con un indicador e iconos. Se mejoró el contraste de tablas y el diseño de encabezados y totales con la paleta existente.
- Los cobros nuevos con tarjeta suman 5 % al importe que paga el huésped. Caja registra el importe base en abonos, ventas POP e ingresos manuales. Los nuevos cobros QR usan el importe base y los recargos históricos se conservan como referencia.
- Pasaron `npm test`, `npm run check` y `npm run build`. Se verificaron el importe al huésped, el importe en caja y el tratamiento de recargos históricos. El permiso guardado del navegador bloqueó la revisión visual de la instancia temporal.

## 2026-11-09 — Novedades, recepción de huéspedes y desayunos

- Se amplió la conversación de Novedades y se muestra ayer y hoy según la hora de Bolivia. Los mensajes quedan guardados y los pendientes anteriores se atienden desde el panel lateral.
- La migración 004 registra el primer usuario y la hora de llegada en la reserva y deja el dato vacío para llegadas históricas. Se verificó un respaldo local antes de incorporar la migración.
- El plan de desayuno se elige en la reserva. El reporte diario lista a cada persona y habitación. Cuenta desde la mañana posterior a la entrada hasta la salida incluida, separa pendientes y omite canceladas.
- Pasaron `npm test`, `npm run check` y `npm run build`. Las pruebas cubren el cálculo por noche, el registro de llegada y la conservación del dato al editar. La revisión visual queda pendiente porque el navegador rechazó el acceso a la instancia temporal.

## 2026-11-07 — Error al cargar el sistema después de iniciar sesión

- La sesión se creaba, pero la carga inicial fallaba al consultar Novedades. Una variante instalada de la migración 002 carecía de la columna para enlazar respuestas.
- La migración 003 agrega la columna solo cuando hace falta. Conserva los mensajes y las respuestas existentes. Se creó y verificó un respaldo local antes de aplicarla.
- Se probó la actualización desde ambas variantes de la versión 002 y el inicio de sesión con las cinco consultas de carga inicial en una copia temporal. La base instalada quedó en versión 003 y pasó la revisión de integridad. Pasaron `npm test`, `npm run check` y `npm run build`.

## 2026-11-07 — Arranque con puertos ocupados

- Se reprodujo el fallo al arrancar una segunda instancia con los puertos 3001 y 5173 ya en uso. `npm run dev` comprueba ambos puertos antes de lanzar procesos. `npm start` reserva el puerto antes de abrir SQLite. Los dos comandos indican la dirección ocupada y cómo reiniciar.
- Verificación: ambos arranques duplicados terminaron sin crear la base temporal. La instancia activa siguió entregando la interfaz y respondiendo a `/api/health` en ambos puertos. Pasaron `npm test`, `npm run check` y `npm run build`.

## 2026-11-07 — Chat de turnos, caja y operación de recepción

- Novedades se presenta como chat grupal con nombre, color, hora, respuestas y separadores por fecha. El panel de pendientes cruza fechas y los mensajes resueltos quedan en el historial. Administración edita nombre, usuario y color de las recepcionistas.
- El buscador superior muestra resultados de reservas y hojas mientras se escribe. El calendario abre en una vista ampliada de 7 días y permite cambiar a 14. Cada ocupación tiene un icono de persona y las reservas pendientes apartan disponibilidad con un contorno transparente. Llegada, salida y cancelación tienen acciones separadas.
- Caja diaria permite que recepción vea y registre ingresos del día. El cuaderno mensual y los egresos requieren administración. Caja incorpora abonos y ventas POP, y conserva los movimientos manuales anulados. El POP registra catálogo, altas y bajas de stock y ventas con control de existencias.
- El recargo QR es del 5 % por cobro, redondeado a centavos y guardado por separado. Así se conserva el saldo base y caja muestra el total cobrado. Los QR anteriores mantienen su importe histórico.
- El talonario es editable por habitación, PAX y desayuno. Queda vacío hasta que el hostel disponga de precios verificados. La migración 002 conserva datos y referencias. Respaldar `backend/data/` con la aplicación detenida antes de actualizar.
- Verificación: `npm test`, `npm run check` y `npm run build` aprobados. Se probó una actualización desde una base v1 ficticia y se revisaron en navegador el chat, buscador, calendario, edición de perfiles y tarifas, caja por rol y venta QR del POP. Se usó una base temporal.
- Pendientes: carga del talonario cuando se confirmen los importes y definición de arqueo por turno y reembolsos.

## 2026-11-06 — Disponibilidad y búsqueda de huéspedes

- El calendario muestra camas libres sobre el total por habitación y fecha. La fecha de salida queda libre y las cancelaciones no descuentan camas.
- El buscador general abre reservas y hojas de consumo. Los listados también buscan por titular o acompañante sin exigir tildes.
- Verificado con un dormitorio de siete camas, una reserva de dos personas y búsquedas por el apellido de la acompañante.

## 2026-11-06 — Tarifas, fechas y hoja de consumo

- Selector de entrada y salida con React DayPicker en español. El formulario muestra las noches y el total antes de guardar.
- Migración 001 con tarifas sugeridas por habitación y canal, importe acordado por noche para todo el grupo y hora de llegada. Las reservas previas conservan una tarifa sin definir.
- Hoja de consumo con hospedaje por noche, servicios, pagos parciales, medios de pago, autor, saldo y anulación administrativa con historial. En cuentas individuales el reparto conserva todos los centavos.
- El calendario marca una noche naranja al cubrir su importe total y amarilla si conserva saldo. Una noche sin tarifa o sin cargo se muestra en gris.
- Validación: `npm test`, `npm run check` y `npm run build` aprobados. En navegador con datos ficticios se comprobó la selección de fechas, el total, la hoja y el cambio de color después de un abono.
- Pendientes: reglas de descuentos, reembolsos y caja por turno. Las tarifas se registran en bolivianos según el importe acordado.

## 2026-10-29 — Base inicial

- Se eligió React + TypeScript + Vite y Node.js + Express + SQLite, con frontend y backend en carpetas separadas y módulos por dominio.
- Se creó calendario por habitación/cama, selección de rangos, movimiento de reservas simples y formularios de alta/edición.
- Se centralizó la regla de disponibilidad en una transacción: checkout exclusivo, privada completa y una cama por persona en dormitorio.
- Se agregaron usuarios con tres roles, configuración inicial sin contraseñas predefinidas, sesiones locales y restricciones de administración en backend.
- Se incorporaron canales manuales configurables y entrada directa. No hay conexión automática a Booking/Hostelworld.
- Se crearon huéspedes y hojas automáticamente con cada reserva. La cuenta compartida depende de una elección explícita; PAX solo indica personas.
- Se dejó el contenido financiero de las hojas pendiente del formato real del hostel. PAX y tipo de hoja quedan fijos tras el alta para evitar inconsistencias durante esta etapa.
- Se agregó bitácora de turno con referencias a habitaciones/reservas, gastos informativos en centavos y resolución de pendientes.
- Se documentaron reglas, permisos, respaldo manual con la aplicación detenida, desarrollo y operación en un solo proceso.
- El instalador/paquete portátil de un botón, respaldo automático, caja, bloqueo por mantenimiento y grupos en varias habitaciones quedan pendientes.

### Verificación

- Pruebas de API aprobadas con SQLite en memoria; cubren disponibilidad, cuentas, atomicidad, permisos y sesiones.
- TypeScript y compilación Vite aprobados. Dependencias instaladas y lockfile generado; la instalación informó cero vulnerabilidades conocidas.
- Revisión en navegador con base temporal: configuración inicial, alta de privada y dormitorio de seis camas, reserva conjunta e individual, cambio de fechas, creación de novedad vinculada y consulta de hojas.
- Se comprobó selección de tres noches arrastrando sobre celdas libres y movimiento de una reserva a otra cama/fecha, conservando sus seis noches.
- Correcciones de QA: etiquetas del menú lateral cuando está contraído y eventos de entrada/lectura de las fechas para reflejar y guardar el rango seleccionado.
- Ninguna prueba pobló la base real del hostel. El arranque y el archivo local requieren que el usuario ejecute los comandos del README.
- Comando `npm run dev` comprobado: frontend en 5173 y API en 3001; tanto la página como `/api/health` a través del proxy respondieron HTTP 200. Servidores temporales detenidos al concluir las pruebas.

### Para el siguiente agente

Primero revisar `AGENTS.md`. Solicitar el modelo real de hoja de consumo antes de implementar cargos o pagos. No borrar datos para adaptar el esquema: incorporar migraciones y respaldo antes de evolucionarlo. Actualizar este archivo y el README al cambiar una regla.
