# Arquitectura y decisiones

## 2026-12-29 — Tarifas acordadas y mañanas con desayuno

La migración 032 agrega `reservation_night_rates.from_total` y `reservation_breakfast_days`. Antes de actualizar, cerrar Atatau y respaldar la carpeta de datos. Las tarifas por fecha anteriores conservan su importe y quedan marcadas como manuales.

En reservas con tarifa común, `nightly_cents` conserva la cotización original y `lodging_total_cents` permite acordar el total en centavos múltiplos de 100. Se distribuyen bolivianos enteros entre las noches y las primeras reciben el sobrante. El servidor guarda las diferencias con la tarifa de referencia en la misma transacción de reserva. Las hojas y el calendario consultan esas tarifas por noche. El ingreso se registra al cobrar.

El indicador `breakfast=1` incluye todas las mañanas. Con `breakfast=0`, `breakfast_days` contiene las mañanas elegidas en el intervalo (entrada, salida]. El reporte diario consulta esa selección antes de calcular los huéspedes de cada habitación.

## Stack elegido

React + TypeScript + Vite para una SPA con CSS propio y componentes nativos. Node.js 22.14+ con Express 5 para la API y `node:sqlite` para persistencia. SQLite usa un archivo y transacciones locales, sin un servicio adicional ni un driver nativo externo. En Node 22.14 esta API aún emite aviso experimental; la versión del runtime se debe fijar y probar cuando se prepare el paquete portátil.

El calendario de ocupación usa CSS Grid, eventos de puntero y drag and drop del navegador. El selector de estadía usa React DayPicker en español. El proyecto conserva su stack local sin ORM ni contenedor.

## Flujo

```mermaid
flowchart LR
  R[Recepcionista en navegador] --> F[Frontend React]
  F -->|JSON /api| A[API Express · permisos y validación]
  A --> M[Módulos de negocio]
  M -->|Transacciones| DB[(SQLite local)]
```

En desarrollo: frontend `127.0.0.1:5173` con proxy de `/api` hacia `127.0.0.1:3001`. En operación compilada: solo Express en `127.0.0.1:3001`, que entrega `frontend/dist` y la API. No se requiere internet después de instalar y compilar.

## Modelo

- `users`: nombre, usuario único, hash de contraseña, rol y estado.
- `platforms`: canales seleccionables. No se eliminan los utilizados.
- `rooms`: tipo y capacidad de referencia.
- `units`: unidad reservable, habitación privada completa o cama individual.
- `reservations`: responsable, PAX, fechas, plataforma, modalidad de hoja, estado y notas.
- `allocations`: relación reserva/unidades para permitir varias camas en una reserva.
- `guests`: personas de una reserva; responsable y acompañantes.
- `folios`: una conjunta, una por persona o una por habitación en una reserva de grupo. Las hojas del grupo se crean con la reserva. El hospedaje se deriva de las tarifas por noche y del rango de la reserva.
- `room_rates`: tarifa sugerida por habitación y canal. El canal directo funciona también como tarifa base. Cambiar una sugerencia no cambia las reservas existentes.
- `folio_services` y `folio_payments`: cargos adicionales y abonos por servicio o fecha de hospedaje. Los abonos anulados conservan su historial y se excluyen de saldos.
- `notes`: mensajes entre turnos con respuesta opcional a otro mensaje, referencias a habitación o reserva y gasto informativo.
- `guest_rates`: sugerencias del talonario por habitación, PAX y desayuno.
- `cash_entries`: ingresos y egresos manuales con anulación administrativa. La consulta de caja también incluye los abonos y ventas POP en su fecha de cobro.
- `pop_categories`, `pop_products` y `pop_movements`: categorías opcionales, catálogo, stock y movimientos. Al eliminar una categoría, SQLite libera la asignación de sus productos. La venta guarda precio, cantidad y recargo antes de actualizar existencias.
- `shift_schedules` guarda horarios semanales por usuario. `cash_turns` guarda instancias de esos horarios y un registro por persona y día para operaciones fuera de horario. La instancia se crea en la misma transacción que el primer movimiento.
- `folio_refunds` y `folio_refund_allocations` guardan el egreso y su aplicación a los cobros originales. `folio_payment_balances` calcula el importe retenido para la hoja y la reserva.
- `audit_log`: acción, registro, usuario y hora. Las operaciones de reservas, hojas y caja guardan valores anterior y nuevo dentro de su transacción. El visor administrativo protege la identidad del superadministrador según el rol.
- `lodging_exchange_rate`: tipo de cambio de respaldo configurado por administración, en unidades de 0,0001 Bs por USD. La conversión prioriza el dato oficial del BCB vigente, aunque provenga del caché. El importe aplicado se guarda en centavos de boliviano.

## Transacciones y disponibilidad

`saveReservation` abre `BEGIN IMMEDIATE`, valida fechas, plataforma, camas y cruces, y escribe reserva, asignaciones, huéspedes, hojas y auditoría. Un error revierte toda la operación. No hay llamadas asíncronas dentro de esa transacción. SQLite también aplica claves foráneas y restricciones de capacidad básica. La regla de cruces se aplica en la aplicación; no escribir asignaciones con SQL directo desde otros módulos.

El día de checkout queda libre para otra entrada. La privada es exclusiva para reservas nuevas y permite compartir mediante traslado explícito o división de la cuenta. En dormitorios, los PAX asignados deben coincidir con el número de camas. Una reserva de grupo mantiene el mismo rango, estado y titular para todos sus cuartos, tanto con hoja conjunta como con hojas por habitación. La migración 013 añade `allocations.pax` para guardar las plazas por unidad. Las reservas anteriores conservan ese campo en `NULL`.

`GET /api/reservations` devuelve `private_stays` con los tramos de PAX de cada reserva por privada y `folio_balances` con el saldo en centavos por ID de hoja. Cada tramo termina como máximo en la salida de su propia cuenta. Se incluyen incorporaciones, separaciones y los vínculos de `reservation_shared_room_owner`. Para mostrar ocupación se excluyen las canceladas y No show. La disponibilidad física sigue usando `reservation_occupancy`, que bloquea la privada una sola vez hasta la última salida vinculada. Son datos de lectura del esquema 031.

El alta y la edición de grupos envían `room_assignments` con `room_id`, `pax` y `unit_ids` por cuarto. La API valida el PAX total, el tipo de cuenta y las asignaciones y devuelve la distribución junto con `unit_ids`. El alta puede incluir `advance_payment`. Los abonos posteriores se registran con `POST /api/folios/:id/stay-payments`, usando el saldo esperado para detectar cambios simultáneos. Ambos usan los cobros de estadía existentes y generan un solo movimiento de Caja Chica por pago.

## Contratos API

La migración 028 agrega `group_folio_by_room` en reservas y `assigned_room_id` y `room_nightly_cents` en hojas. Las reservas existentes conservan sus cuentas. Para crear un grupo con hojas separadas, se envía `group_folio_by_room: 1` y la tarifa de cada cuarto en `room_assignments[].room_nightly_cents`. La suma debe coincidir con `nightly_cents`. La API crea una hoja por cuarto en la transacción de reserva y devuelve su saldo en `room_folios`. Los abonos se aplican por hoja. La tarifa de una noche ajustada se reparte por proporción de las tarifas base, con PAX como referencia para grupos con tarifa base cero.

`GET /api/reservations/:id/room-folios/split` devuelve la distribución sugerida por PAX, los consumos vigentes y una versión para detectar cambios. El POST en la misma ruta recibe esa versión, las tarifas por cuarto y el destino de cada consumo. En la transacción se comprueba la versión y la tarifa total, se reutiliza la hoja original para un cuarto y se crean las restantes. Se trasladan los cargos con sus abonos, manteniendo los identificadores referenciados por devoluciones y comprobantes. Los abonos de hospedaje vigentes requieren conciliación previa. La operación conserva las plazas y usa el esquema 028.

La migración 029 añade `reservation_splits`, `reservation_split_guests` y `folio_split_credits`. Antes de actualizar se respalda la carpeta de datos con Atatau cerrado. El GET de `/api/reservations/:id/partial-stay?day=YYYY-MM-DD` devuelve los huéspedes, sus plazas, el importe transferible por noche y una versión de la reserva y sus abonos. El POST exige esa versión, la fecha, los huéspedes, el modo, las tarifas nocturnas de ambos grupos y el abono elegido en centavos. Para traslado exige las plazas de destino.

La reserva de origen conserva su PAX histórico y sus huéspedes. Las plazas del dormitorio de quienes se separan terminan en la noche de la división y se asignan a la reserva vinculada o al nuevo destino. Si siguen en la misma habitación privada, el origen conserva la única plaza exclusiva y ambas cuentas apuntan al mismo cuarto. Los desayunos usan la distribución de cada noche. La migración conserva las asignaciones anteriores.

El abono se aplica a partir de la noche de la división, con un mínimo que evita dejar un exceso de abono en el origen y un máximo que respeta los abonos disponibles y la tarifa de destino. Los créditos referencian las aplicaciones de cobros originales y se reflejan como un débito y un crédito internos. Los comprobantes y la caja mantienen su registro original. Los reembolsos del cobro original se limitan al importe que queda sin traspasar. La operación se hace en una transacción con disponibilidad, ambas hojas, tarifas, consumos previos y auditoría.

La migración 030 permite varias divisiones por reserva. Una segunda división usa los huéspedes y plazas que quedan en la fecha elegida. Cada traspaso registra la hoja y noche de origen junto al recibo inicial, de modo que el crédito recibido puede pasar a otra hoja vinculada. La reserva expone todos sus vínculos en `partial_stays`. En una privada compartida, la asignación física dura hasta la última salida vinculada del mismo cuarto. Las salidas y ampliaciones se guardan por cuenta. El backend protege la llegada histórica y las noches con movimientos de caja, traspasos o cambios de plaza contra recortes. Respaldar la carpeta de datos antes de aplicar la migración.

La migración 031 incorpora `reservation_private_shares`. El selector consulta `GET /api/reservations/:id/private-destinations` con `day` y `end`. Si se elige compartir, el traslado indica `share_with_reservation_id`. Se vuelve a verificar la reserva anfitriona y su capacidad disponible en cada noche dentro de la transacción. La reserva anfitriona conserva la ocupación física de la privada y los huéspedes que se incorporan conservan su hoja. Al ampliar la estadía o ajustar la capacidad se comprueba el PAX combinado. El vínculo explícito se aplica a traslados, con reservas completas para las altas nuevas. Respaldar la carpeta de datos antes de aplicar la migración.

La migración 027 amplía `reservations.status` con `no_show` y guarda el momento del registro en `no_show_at`. El servidor revisa al arrancar y cada 30 segundos las reservas pendientes o confirmadas que no tienen entrada registrada y cuya llegada es anterior al día local. Una actualización atómica marca la reserva completa. La disponibilidad y desayunos excluyen el estado, mientras que las consultas históricas conservan las asignaciones, hojas y abonos. Antes de aplicar la migración, respalda la base con Atatau cerrado.

`POST /api/reservations/:id/reverse-no-show` exige una sesión de superadministrador y el `expected_no_show_at` de la reserva abierta. Valida los cruces para todo el rango original y que las plazas futuras sigan habilitadas. Registra la corrección de la llegada y conserva la hora del No show en auditoría. Si la fecha de salida es anterior al día local, registra también la salida con la fecha y el turno previstos. Las hojas y los pagos mantienen su identidad. Se usa el esquema existente.

La migración 026 agrega `reservation_departures` con fecha prevista, fecha de registro, responsable si fue manual y turno asignado cuando se puede identificar. El servidor cierra las estadías con estado `in_house` y `check_out` anterior al día local al iniciar y cada 30 segundos. El registro de la salida y el cambio de estado se guardan juntos. El turno se busca alrededor de las 12:00 de Bolivia de la fecha prevista y queda disponible en `GET /api/cash/turns/:id`.

`POST /api/reservations/:id/reopen` verifica que la salida siga vigente. Para una salida vencida acepta los campos de extensión y valida las plazas y el nuevo rango en la misma transacción que revierte el registro. Las hojas de consumo mantienen sus cobros.

`POST /api/cash` admite `cash_box: "reserve"` para registrar efectivo en Bs en Caja Chica después del aporte inicial del superadministrador. La migración 025 conserva los identificadores y turnos de los movimientos existentes. Los nuevos movimientos de Caja Chica son acumulados y se guardan con autor y sin turno. El alta, la corrección y la anulación validan en la misma transacción cualquier reducción de saldo. `GET /api/cash/change-fund` devuelve el saldo acumulado y el historial, incluidos ingresos, egresos, vueltos y anulaciones.

`PUT /api/reservations/:id` acepta `bed_change` con `day` (hoy en Bolivia) y `changes`, una lista de objetos con `slot`, `from` y `to`. Cada tramo de `occupancy` identifica su plaza estable con `slot`, la asignación inicial con `original_unit_id` y al huésped incorporado, si corresponde, con `guest_id`. La migración 024 aplica estos cambios sobre los tramos de ocupación. La actualización valida la cama de origen y la disponibilidad del destino dentro de la misma transacción que registra la auditoría.

`GET /api/cash/camilo?month=AAAA-MM` requiere sesión de cualquier rol y devuelve `estimated_cents` y `reservations` con el detalle en Bs por mes de registro del abono. El método `A/C CAMILO` cubre exclusivamente hospedaje: participa en el saldo de la hoja y las noches cubiertas, pero queda fuera del libro de ingresos/egresos de Caja. El estimado suma importes vigentes retenidos y no concilia transferencias recibidas del intermediario. Los reembolsos de ese método se rechazan; las correcciones y anulaciones conservan la auditoría y actualizan el estimado. Las cancelaciones de reservas conservan esos registros hasta corregirlos o anularlos explícitamente.

La migración 019 reconstruye `folio_payments` para ampliar la restricción de medios y limitar Camilo al hospedaje, conserva claves, turnos, índices y referencias, recrea `folio_payment_balances` y comprueba `foreign_key_check` dentro de la transacción. Respaldar con la aplicación detenida antes de migrar.

`GET /api/reservations` añade `camilo` (existe cobertura vigente del intermediario) y `folio_balance_cents`, suma de cargos pendientes de todas las hojas de la reserva, calculada por las mismas reglas del detalle. El frontend usa ese saldo para el botón rojo de la hoja y mantiene el acceso a cuentas individuales.

`POST /api/folios/:id/services/:serviceId/void` permite a los roles autenticados eliminar de la deuda un servicio manual o un consumo del Pub con motivo obligatorio. La transacción valida la hoja y los abonos retenidos, marca el cargo como anulado y registra la auditoría. Para consumos del Pub también repone el stock y registra su movimiento de entrada. La operación reutiliza la columna `folio_services.voided` de la migración 018.

`PATCH /api/folios/:id/services/:serviceId` edita la fecha, nombre, detalle y precio base de un servicio manual vigente. Recibe los cuatro valores originales en `expected` para detectar cambios concurrentes. La validación respeta los abonos retenidos y los ajustes de redondeo. La hoja expone el precio original en `base_total_cents` y el importe con ajustes en `total_cents`.

Los productos del Pub guardan una foto JPEG por producto en `pop_product_photos`. El catálogo devuelve su revisión y la imagen se sirve por `GET /api/pub/:id/photo`. En una venta a cuenta, el movimiento se vincula a un servicio de la hoja en la misma transacción que descuenta el stock. Solo los pagos y devoluciones de ese servicio se contabilizan en Caja Pub.

`DELETE /api/pub/:id` requiere permiso administrativo. Retira el producto del catálogo y elimina su foto, registrando la acción en auditoría. La fila del producto conserva su identificador para los movimientos históricos y no admite nuevas ventas ni ajustes de stock.

`POST /api/reservations/:id/move` registra un traslado con fecha, unidades de destino, salida y tarifa opcional. Usa la vista `reservation_occupancy` para validar cruces y conservar los tramos anteriores. `PATCH /api/folios/:id/lodging-rate` ajusta las tarifas de un rango dentro de la estadía y valida que cada cargo cubra los abonos aplicados. `POST /api/scanner/document` devuelve una imagen JPEG de Windows WIA a una sesión autenticada. El archivo temporal se elimina después de la captura.

`POST /api/reservations/:id/guests` registra una incorporación desde `joined_on` hasta la salida, con la unidad y tarifa adicional por noche. Valida capacidad, cruces y el estado de la reserva en una transacción. Las incorporaciones se guardan en `guests` y aparecen en `added_guests`. El PAX original sigue siendo la base de reparto de las hojas existentes. La hoja conjunta suma la tarifa adicional por fecha y la modalidad individual crea una hoja para el nuevo huésped.

Todas las rutas privadas requieren cookie `atatau_session`. Errores JSON `{ "error": "mensaje" }` con 400, 401, 403, 404 o 409 según corresponda.

| Ruta | Operación |
| --- | --- |
| `GET /api/health` | Salud del servidor |
| `GET /api/auth/status` | Estado inicial y sesión actual |
| `POST /api/auth/setup` | Primer superadministrador; solo una vez |
| `POST /api/auth/login`, `/logout` | Abrir/cerrar sesión |
| `GET/POST /api/users`, `PATCH /api/users/:id` | Listar, crear, editar perfil y activar/desactivar con jerarquía de roles |
| `PATCH /api/users/:id/password` | Cambiar la contraseña y revocar las sesiones de la cuenta. Solo superadministrador |
| `GET/POST /api/rooms`, `PATCH /api/rooms/:id` | Consulta, alta, nombre y habilitación |
| `GET/POST /api/reservations`, `PUT /api/reservations/:id` | Consulta con responsables, alta y reemplazo validado. Un alta confirmada del canal directo con entrada hoy en Bolivia registra la llegada y el cobro opcional en la misma transacción |
| `POST /api/reservations/:id/extend` | Agregar noches con una tarifa propia, previa comprobación de fechas y disponibilidad |
| `GET /api/reservations/breakfast?day=AAAA-MM-DD` | Personas con desayuno para la fecha de servicio, con su habitación y estado |
| `GET/POST /api/platforms`, `PATCH /api/platforms/:id` | Canales e inhabilitación |
| `GET/POST /api/notes`, `PATCH /api/notes/:id` | Novedades y resolución |
| `PUT /api/rooms/:id/rates/:platformId` | Guardar o quitar tarifa sugerida, solo administración |
| `PUT /api/rooms/:id/guest-rates` | Guardar o quitar una tarifa por PAX y desayuno, solo administración |
| `GET /api/folios`, `GET /api/folios/:id` | Hojas con habitación y meses de servicio y abono, y detalle de cargos y abonos |
| `POST /api/folios/:id/services`, `POST /api/folios/:id/payments` | Registrar servicio o abono por cargo |
| `POST /api/folios/:id/payments/:paymentId/void` | Anular abono, solo administración |
| `GET /api/cash/turns`, `GET /api/cash/turns/:id` | Listado paginado y movimientos por turno. `current` resuelve el de la sesión. Recepción consulta sus propios turnos |
| `GET/POST /api/shifts`, `PUT /api/shifts/:id` | Consultar y ajustar el horario semanal desde administración |
| `POST /api/folios/:id/payments/:paymentId/refunds` y variante `stay-payments` | Registrar un reembolso por importe base y motivo con una cuenta activa de recepción o administración |
| `GET /api/cash/daily`, `GET /api/cash/monthly?month=AAAA-MM` | Caja por fecha para administración. La ruta diaria devuelve el turno actual para recepción. Cada movimiento incluye el importe base y su aporte al efectivo físico |
| `POST /api/cash`, `POST /api/cash/:id/void` | Todos los roles pueden registrar movimientos manuales. Recepción registra los del día en su turno. La anulación requiere permiso administrativo. Caja Pub admite ingresos y egresos manuales, además de los ingresos de ventas de inventario |
| `GET /api/bcb/usd` | Cotización oficial, vigencia, disponibilidad y tipo de cambio aplicable a tarifas |
| `GET/PUT /api/lodging-exchange-rate` | Consultar y configurar el tipo de cambio de respaldo. Solo administración escribe |
| `GET /api/audit` | Historial paginado de reservas, hojas y caja, solo administración |

Todos los roles autenticados pueden editar abonos activos sin devoluciones y registrar reembolsos parciales o totales. Una edición del medio de pago conserva las aplicaciones, el responsable y el turno del cobro, y registra la corrección en auditoría. La anulación requiere permisos de administración.
| `GET/POST /api/pop`, `PATCH /api/pop/:id` | Consultar catálogo y gestionarlo con permiso administrativo |
| `GET/POST /api/pub/categories`, `PATCH/DELETE /api/pub/categories/:id` | Consultar categorías. Las altas, cambios y bajas requieren administración |
| `GET /api/pop/movements`, `POST /api/pop/:id/movements` | Historial y movimientos de stock. Recepción puede registrar ventas |

La interfaz no expone aún renombrar habitaciones aunque la API lo permite. No hay API de borrado. Las respuestas de reservas incluyen `unit_ids` y huéspedes; habitaciones incluyen sus `units`. El frontend carga colecciones pequeñas tras cada cambio. Este límite es deliberado para una recepción; añadir consultas por rango/paginación cuando el volumen medido lo justifique.

## Acceso y operación local

Contraseñas con scrypt, salt aleatorio y comparación constante. Sesiones aleatorias en memoria, cookie HttpOnly/SameSite=Strict y duración de 12 horas. Caja consulta el horario sin crear turnos. Los cobros, abonos, devoluciones y movimientos manuales resuelven el turno dentro de la transacción. Las instancias programadas conservan sus horas y solo se reutilizan mientras estén abiertas. Roles consultados en cada petición. Inicio de sesión limitado a ocho fallos por IP en 15 minutos. Los controles de Host y Origin acotan acceso al equipo local y puertos conocidos.

En Windows, un `radmin.json` válido habilita un segundo listener en TCP 3001, en la IPv4 del adaptador Radmin VPN. Una configuración ausente o inválida deja disponible solo el listener local. Ambos comparten Express, las sesiones, SQLite y las tareas programadas. Se verifica la IP del socket, se ignoran cabeceras de proxy y se exige el Host esperado. Toda escritura por VPN exige el Origin exacto de la página. La configuración del primer usuario sigue limitada a loopback. Los permisos por rol se validan en la API y el transporte usa HTTP dentro del túnel de Radmin.

Se conservan dos configuraciones excluyentes. Con `host` y `clients` se comprueba cada IP autorizada. Con `host` y `"mode": "network"` se aceptan clientes IPv4 de 26.0.0.0/8 distintos del host en el listener de la VPN. La aplicación no conoce el nombre de la red virtual. Usar solo la red privada del hostel en recepción.

`Configurar-Radmin.cmd` ejecuta `backend/src/configure-radmin.js` con el Node incluido. Reserva el puerto local durante la copia de datos y guarda la configuración anterior en el respaldo. La elevación de permisos se utiliza únicamente para administrar la regla `HostelAtatau-Radmin-Network-3001` de Windows Firewall, restringida al adaptador, la IP local de Radmin, TCP 3001 y el rango de origen de la VPN. La configuración se activa después de aplicar la regla. Al desactivar, se retira primero el archivo para volver al acceso local aunque se deniegue el permiso de Windows. No se modifica el esquema SQLite.

## Persistencia y evolución

Esquema inicial en `backend/src/core/schema.sql`. Las migraciones usan transacciones y `PRAGMA user_version`. La 002 reconstruye la tabla de reservas conservando sus claves y valida referencias con `foreign_key_check` antes de confirmar. La 003 agrega el enlace de respuesta en Novedades cuando falta. Respaldar la base antes de actualizar. `ATATAU_DB` permite bases temporales para pruebas.

Los abonos vigentes bloquean eliminar una fecha pagada en parte o por completo y modificar su tarifa. El API valida el saldo y escribe el abono dentro de una transacción. La comisión de tarjeta se guarda aparte del principal. Caja consulta el importe base en hojas, ventas POP e ingresos manuales. Los reembolsos registran una salida en el turno actual por el medio original y reducen el importe retenido en la hoja. Quedan pendientes el conteo físico para arqueo y la integración real de canales.

## Redondeo de cobros en bolivianos

El servidor recalcula el ajuste en centavos a partir del importe original. Los cobros de reserva, hoja y venta directa del Pub admiten `charge_rounding` con `exact`, `down` o `up`. Por defecto se mantiene el importe exacto. Una hoja solo admite ajuste al cubrir el saldo completo. El ajuste se guarda en `folio_payments.charge_adjustment_cents` y se revierte al anular el pago. En una venta directa, el Pub comprueba el subtotal contra el catálogo antes de redondearlo y guarda la diferencia en auditoría. Los abonos parciales y movimientos libres envían el importe elegido.

En cobros con tarjeta, `card_rounding` opera sobre la suma del principal y el 5 % de comisión. Se valida que el total cubra el principal y se guarda la diferencia en `surcharge_cents`. El efectivo extranjero admite `round_foreign_down` para USD y EUR. Se mantiene `round_usd_down` para clientes anteriores.

## 2026-11-18 — Operación y correcciones

`PUT /api/reservations/:id` permite a todos los roles autenticados editar, cancelar y reactivar reservas; conserva las reglas de fechas, disponibilidad y pagos. `POST /api/reservations/:id/operation` permite a todos los roles confirmar, registrar llegada/salida y adelantos pendientes. Reconstruye los campos persistidos dentro de la transacción e ignora cambios generales del cuerpo: únicamente aplica la transición y sus cobros. Las rutas de ampliación, incorporación y traslado conservan el acceso diario.

Las rutas PATCH y de anulación de hojas permiten todos los roles autenticados y conservan su auditoría. Se conservan cobros y reembolsos para todos los roles. `PATCH /api/cash/:id` corrige fecha, concepto, importe y medio de un movimiento manual activo, recalcula comisión y conserva autor/turno; permite todos los roles autenticados, como su anulación. Todos los cambios guardan auditoría.

Las consultas de Caja añaden `reservation_id` y `accommodation` (nulos para movimientos sin reserva), y el estimado Camilo añade `accommodation`. La ubicación usa los lugares distintos de `reservation_occupancy`, incluidos grupos, incorporaciones y traslados; no implica una foto histórica del alojamiento al instante del cobro. No cambia el esquema ni requiere migración. Estas reglas reemplazan las menciones anteriores de edición/anulación por administración o recepción.

## 2026-11-18 — Pago completo de hospedaje

`POST /api/folios/:id/stay-payments` acepta `scope: "folio"` para cobrar todas las noches pendientes de una hoja, conjunta o individual. `full_stay: true` exige que el importe coincida con todo su saldo de hospedaje. Se conserva el alcance anterior de reserva de grupo si se omite scope. `expected_balance_cents` se valida dentro de la transacción; un cambio de saldo o un reintento del cobro se rechaza sin escrituras parciales. No incluye servicios. Las correcciones de un cobro conjunto conservan sus hojas destinatarias.

Las altas y operaciones de reserva aceptan `stay_payment: {method, amount_cents}`. Es un pago completo de todas las hojas de esa reserva, con saldo recalculado por el backend, fecha local y recibo agrupado. Se puede guardar sin cambiar estado, junto a una confirmación o con una salida. No se permite en canceladas ni combinado con adelanto o cobro de entrada. Recepción puede cobrar, corregir y anular conservando historial. La reserva, transición, aplicaciones por noche, caja y auditoría se escriben en la misma transacción. Reutiliza las tablas actuales: no hay migración.

## 2026-11-18 — Corrección del alcance de permisos (v1.15.1)

Se retira la restricción de modificaciones de v1.15.0. La interfaz de todos los roles utiliza PUT para editar reservas, habilita campos y acciones de cancelación/reactivación y permite arrastrar las reservas compatibles. La ruta de operación permanece para compatibilidad; el borrado físico no tiene endpoint. Caja y hojas vuelven a permitir correcciones y anulaciones a cualquier sesión activa. Las anulaciones son lógicas, preservan registros, saldos, autoría y auditoría, y las canceladas no se incluyen en el calendario. No se amplían permisos de usuarios, productos ni configuración administrativa.

## 2026-11-19 — Inicio de escritorio para Windows (v1.16.0)

Atatau.exe es un ejecutable WinForms de .NET Framework compilado desde scripts/windows/Atatau.cs, sin bibliotecas adicionales. Un mutex local evita dos iniciadores simultáneos. La aplicación inicia el Node incluido con CreateNoWindow y una tubería privada de entrada, conserva ATATAU_DB explícito o usa la misma ubicación LocalAppData del iniciador anterior. Tras comprobar /api/health (ok y app=hostel-atatau), abre el navegador predeterminado. Su ventana permite abrir recepción y cerrar el proceso propio; nunca detiene una instancia externa reconocida.

El argumento --desktop activa el cierre por comando shutdown en stdin o por cierre de la tubería si el iniciador termina inesperadamente. No existe una ruta HTTP de apagado. El backend cierra el servidor y SQLite usando su cierre habitual y conserva la vigencia de turnos con horario. El ejecutable espera la salida del proceso antes de cerrar su ventana, sin terminarlo a la fuerza. El empaquetador compila como winexe x64 y fija las versiones del archivo y ensamblado desde VERSION.txt. Se conserva el CMD para diagnóstico. No cambia el esquema ni la ubicación de los datos.


## 2026-11-20 — Caja Pub continua e inicio de Windows en el área de notificación

`GET /api/cash/pub` devuelve el libro de Pub para cualquier sesión autenticada, con el enmascaramiento de autor que aplica al resto de Caja. Usa las mismas fuentes y mantiene los registros anulados para consulta. La vista suma las partidas activas por medio, con los reembolsos como egresos. Los movimientos siguen vinculados a su turno para auditoría. Las consultas de Caja Chica conservan sus filtros.

Atatau.exe usa NotifyIcon y ApplicationContext para vivir en el área de notificación. El menú abre recepción en el navegador predeterminado o cierra el proceso propio a través de su tubería privada. El icono del ejecutable y del área de notificación usan el mismo símbolo que el acceso, el menú y la pestaña en la web. No hay migración de datos.


## 2026-11-20 — Saldo acumulado del Pub y detalle de mi turno

`GET /api/cash/pub/summary` devuelve el neto acumulado de Caja Pub en centavos de efectivo y medios no físicos, a partir del libro compartido de caja. Los egresos y reembolsos restan y las anulaciones quedan fuera del cálculo. La tabla inferior usa el endpoint del turno actual de la sesión con `box=pub`. Ambos alcances se calculan a partir de la misma fuente de movimientos, sin cambios de esquema.
