# Hostel Atatau

Versión **v1.31.0** · 29 de diciembre de 2026. El ZIP de Windows incluye `VERSION.txt` para identificar la versión instalada.

Sistema web local para recepción. **Primera base funcional**, con React + TypeScript + Vite en `frontend/` y Node.js + Express + SQLite en `backend/`. Los datos se guardan en un archivo local; no se usa ningún servicio externo para operar.

## Usar en Windows sin instalar herramientas

Descarga el ZIP de Windows x64 desde [Releases](https://github.com/yang2504/atatau/releases/latest). Extrae toda la carpeta y abre **Atatau.exe** con doble clic. La aplicación inicia el sistema sin mostrar CMD ni PowerShell y abre [Hostel Atatau](http://127.0.0.1:3001) en tu navegador. El icono de Atatau queda junto al reloj de Windows, a veces bajo la flecha de iconos ocultos. Haz doble clic en él para volver a recepción o clic derecho y **Cerrar Atatau** para detener el sistema. Cerrar el navegador deja el sistema disponible desde ese icono.

Si aparece un mensaje de archivo faltante, haz clic derecho en el ZIP y elige **Extraer todo**. Abre Atatau.exe desde la carpeta extraída, al lado de `runtime`, `backend` y `frontend`. Puedes crear un acceso directo de Atatau.exe en el escritorio con las opciones habituales de Windows.

El paquete es para Windows 10/11 de 64 bits e incluye Atatau.exe, Node.js, SQLite, el servidor y la interfaz compilada. El iniciador usa .NET Framework 4, incluido en Windows 10/11. Usa el navegador instalado en la computadora. Una vez descargado y extraído, funciona sin internet, npm ni permisos de administrador.

Los datos del paquete se guardan en `%LOCALAPPDATA%\HostelAtatau\data` para la cuenta de Windows que lo ejecuta. Puedes abrir esa ubicación con `Win+R`.

Para actualizar en la PC de recepción, cierra Atatau con **Cerrar Atatau** (o Ctrl+C si usabas el iniciador antiguo) y copia la carpeta de datos como respaldo. Descarga el ZIP de la nueva versión, extráelo en una carpeta nueva y abre su `Atatau.exe` desde la misma cuenta de Windows. El sistema abrirá la base existente y aplicará las migraciones. Verifica tu sesión y tus reservas antes de retirar el acceso directo anterior.

Si vas a trasladar una base de desarrollo, detén las dos instancias y copia el contenido de `backend/data/` a `%LOCALAPPDATA%\HostelAtatau\data` antes del primer arranque del paquete. Respalda la carpeta de destino si ya contiene datos.

## Consultar y operar desde casa por Radmin VPN

**En recepción, una sola vez.** Instala Radmin VPN y conecta la PC únicamente a la red privada del hostel. Atatau reconoce el adaptador de Radmin y las direcciones de la VPN, pero no distingue los nombres de las redes. Cualquier equipo que pueda llegar a recepción por Radmin podrá ver el inicio de sesión. Para consultar o registrar datos se exige una cuenta activa con los permisos correspondientes. [Ayuda de Radmin VPN](https://www.radmin-vpn.com/es/help/)

1. Si instalas Atatau por primera vez, abre **Atatau.exe** y crea el superadministrador en recepción. Si actualizas una instalación anterior, usa la misma cuenta de Windows y extrae todo el ZIP en una carpeta nueva.
2. Cierra Atatau desde el icono junto al reloj. Con Radmin conectado, abre **Configurar-Radmin.cmd** junto al nuevo **Atatau.exe**, elige **1** y pulsa Enter. El programa crea una copia de los datos y la configuración anterior en `%LOCALAPPDATA%\HostelAtatau\respaldo-radmin-…`. Acepta la solicitud de administrador de Windows para ajustar el firewall. Anota la dirección que muestra el configurador.
3. Abre **Atatau.exe** de esa carpeta. Mantén recepción encendida con Atatau y Radmin en ejecución. No se necesita abrir puertos del router ni instalar Radmin Server.

**En cada computadora remota.** Instala Radmin VPN, únete a la misma red privada, abre la dirección indicada (por ejemplo, `http://26.10.20.30:3001`) e inicia sesión con tu usuario de Atatau. Solo se instala Atatau en recepción. Las consultas y los cambios usan la base de recepción. No hace falta registrar las IP de los equipos remotos ni repetir el configurador al agregar otra computadora.

- Si cambia la IP de Radmin de **recepción**, vuelve a ejecutar la opción **1** con Atatau cerrado y comunica la nueva dirección. Si Atatau arrancó antes de conectar Radmin, reinícialo después de conectar la VPN. **Iniciar-Atatau.cmd** permite consultar los avisos de arranque en la consola.
- Para volver al uso local, cierra Atatau y elige **2** en **Configurar-Radmin.cmd**. Se retira la configuración de acceso remoto y la regla de red creada por este configurador. Las reglas de Windows de instalaciones anteriores se conservan.
- La actualización por sí sola conserva el modo anterior con IP individuales. La opción **1** lo sustituye por el acceso por red. Para conservar la restricción individual, deja tu `radmin.json` con `host` y `clients` y las reglas de firewall anteriores. El navegador usa HTTP dentro del [túnel cifrado de Radmin](https://www.radmin-vpn.com/es/security/).

## Desarrollo desde el código fuente

- Node.js **22.14 o superior de la rama 22** (o una versión posterior compatible). Esta base usa `node:sqlite`; Node 22.14 lo incluye con aviso experimental. No hace falta instalar SQLite, PostgreSQL, Docker ni compiladores nativos.
- Internet se usa para descargar dependencias al preparar el proyecto y para consultar el dólar oficial al pulsar **Tipos de cambio** o activar la conversión de tarifas. El resto de la aplicación compilada funciona sin internet.

Desde la carpeta raíz:

```powershell
npm install
npm run dev
```

Abrir **http://127.0.0.1:5173**. Crear el primer superadministrador en la pantalla inicial, después agregar habitaciones en **Habitaciones**. No existen contraseñas predefinidas ni huéspedes de ejemplo en la base real.

Para operar con un solo proceso después de compilar:

```powershell
npm run build
npm start
```

Abrir **http://127.0.0.1:3001**. En este modo Node sirve tanto el frontend compilado como la API. Detener con `Ctrl+C`.

Si el arranque indica `EADDRINUSE`, el puerto ya está ocupado. Prueba abrir la dirección indicada. Si ya está abierta una instancia del sistema y necesitas reiniciarla, pulsa `Ctrl+C` en su terminal antes de volver a ejecutar el comando.

Para generar el paquete de Windows desde el código, instala las dependencias con `npm ci` y ejecuta `powershell -ExecutionPolicy Bypass -File scripts/package-windows.ps1` desde la raíz. El script compila Atatau.exe con el compilador de .NET Framework de Windows, incorpora la versión de VERSION.txt, descarga la versión fijada de Node.js, verifica su suma SHA-256 y empaqueta solo los componentes de ejecución. Iniciar-Atatau.cmd se conserva como alternativa de diagnóstico con consola.

## Qué funciona

- La pestaña **Caja Pub** muestra arriba su saldo acumulado de todos los turnos, con efectivo y transferencias por separado. Abajo, **Caja Pub → Mi turno** muestra solo los movimientos y el neto del turno activo de la persona conectada. Cada movimiento conserva su autor y fecha. Las anulaciones quedan visibles en el turno y se excluyen del saldo.

- Calendario de 7, 14 o 21 días (14 al abrir) con encabezado fijo, iconos de personas y filas por cama. Permite seleccionar rangos, navegar por fechas y crear reservas. Todos los roles pueden editar y cancelar reservas. Arrastrar una reserva de una cama o privada conserva el número de noches. Las reservas de varias camas se reubican desde su formulario.
- En la vista de 21 días, los nombres de huéspedes se distribuyen en varias líneas. En reservas que ocupan una o dos columnas, los accesos a la hoja de consumo y a alargar estadía pasan debajo del nombre. Puedes abrir la reserva para consultar el nombre completo.
- Al elegir **Tarjeta**, el desglose distingue el total a cobrar, el importe que ingresa en caja y la comisión del 5 %.
- La cuadrícula ocupa el espacio disponible y se desplaza por separado, con las fechas y los nombres de habitación visibles al recorrer filas y columnas. Al abrir un modal, el fondo conserva su posición. En ventanas muy pequeñas también puedes desplazar la página para llegar a los controles.
- **Resumen de hoy** deja los totales a la vista. Pasa el mouse por la barra para desplegar las tarjetas sobre el calendario. También puedes tocar el título o usar Enter y cerrar con Escape. Cada contador abre directamente su detalle.
- **Llegadas** y **Salidas** resaltan en ámbar los pendientes de hoy sin revisar. Al abrir la lista verás las reservas nuevas marcadas y el aviso quedará revisado. El contador sigue mostrando el total pendiente. **PAX** y **Libres** indican cambios en verde. Las revisiones se guardan por usuario y día en cada navegador.
- Con el calendario visible y sin ventanas de edición abiertas, la vista consulta cambios cada minuto y al volver a la pestaña. En pantallas estrechas puedes elegir **7 días**. Las vistas más largas admiten desplazamiento dentro de la cuadrícula.
- El calendario abre dos días antes de hoy y resalta la columna de hoy. El botón **Hoy** vuelve a esa vista. Busca una habitación por nombre o número y distingue privadas y dormitorios por sus encabezados.
- El calendario omite el encabezado grande de página y usa columnas y filas compactas para mostrar más fechas y camas. Los nombres de cuartos y camas conservan contraste y negrita. Nueva reserva está junto a los filtros.
- Las tarjetas de PAX, plazas disponibles, llegadas y salidas del inicio abren el detalle de hoy. Las llegadas incluyen reservas confirmadas y por confirmar. El icono de recibo de una reserva abre su hoja de consumo o permite elegir entre sus hojas individuales.
- En **Hojas de consumo**, los nombres largos y las habitaciones del grupo se distribuyen en varias líneas. En una pantalla angosta cada cuenta muestra sus datos y el botón **Abrir hoja** en un bloque.
- Cada reserva muestra las iniciales de quien registró su estado actual con **R** para reserva, **E** para entrada y **S** para salida. Al abrir la reserva o su hoja se ven los responsables de cada etapa. Las salidas anteriores al registro de auditoría pueden aparecer sin responsable.
- Privadas completas y dormitorios con camas individuales. Administración puede editar el nombre y la capacidad desde **Habitaciones**, además de habilitar e inhabilitar.
- El calendario muestra las camas libres de cada dormitorio y el total de PAX por noche en cada privada. El día del traslado, los huéspedes pasan a contar en el destino. Al separar cuentas sin cambiar de cuarto, el total de personas se conserva.
- En una privada compartida, pulsa el recibo del tramo compartido para ver los nombres, PAX y hojas de esa noche. Una hoja en rojo indica el saldo pendiente de toda su cuenta, incluidos los servicios. Pulsa **Abrir hoja** para cobrar únicamente en esa cuenta. Si queda algún saldo, el recibo sigue en rojo.
- También puedes buscar la privada ocupada por nombre o número en la barra superior, consultar **Habitaciones** o pulsar **Ver hojas** desde la hoja de un huésped que comparte el cuarto hoy. **Hojas de consumo** conserva la búsqueda por los cuartos anteriores. En el Pub, elige el cuarto de la noche actual y verifica el nombre de la hoja antes de cargar un consumo.
- Abre **Leyenda e instrucciones** debajo del calendario para consultar el significado de los iconos, los colores y cómo arrastrar una reserva.
- La barra superior permanece visible al desplazarse. **Buscar huésped** muestra resultados en vivo y abre reservas u hojas de consumo. Incluye acompañantes y búsquedas sin tildes. El menú lateral agrupa las pantallas por área.
- **Reservas** se muestra en páginas de diez. Combina la búsqueda con los filtros **En casa**, **Reservas**, **Salidas** y **Canceladas**. El filtro **Reservas** reúne pendientes y confirmadas. **Salidas** incluye las pendientes del día y las registradas.
- La interfaz usa texto base de 18 px con la configuración predeterminada del navegador. Los botones, pestañas y estados tienen colores de mayor contraste y un indicador visible al navegar con el teclado.
- **Tipos de cambio** destaca el importe oficial en bolivianos por dólar, su estado de vigencia y la hora de la última consulta exitosa. Si falla la consulta, muestra el último dato guardado con un aviso. La conversión de tarifas usa la misma consulta.
- Reservas con responsable, PAX, acompañantes opcionales, canal, fechas, notas y estado. Detección de cruces en backend dentro de una transacción.
- El botón **+** de una reserva activa en el calendario abre **Alargar estadía**. Puedes agregar noches antes de la llegada o después de la salida. Las noches originales conservan su tarifa y sus abonos. Las adicionales usan la tarifa normal indicada al guardar. La sugerencia viene del talonario por PAX y desayuno o de la tarifa directa de la habitación.
- Booking, Hostelworld y entrada directa disponibles. Agregar/inhabilitar plataformas conserva el historial. Son etiquetas de origen: **no hay sincronización con plataformas externas**.
- Tres roles con permisos verificados en API. Sesiones de 12 horas; contraseñas con scrypt y salt. Desactivar un usuario impide nuevas peticiones con su sesión.
- Selector visual de entrada y salida en el formulario, con resumen de noches y total del hospedaje antes de guardar.
- Las reservas vinculadas muestran el mismo calendario de fechas. La llegada registrada queda marcada. Puedes elegir otra salida en el rango permitido o abrir **Alargar estadía** para añadir noches.
- En **Cambiar de habitación** y en el traslado al **Separar huéspedes y cuenta**, una privada con huéspedes alojados puede aparecer como **Compartir con** si tiene plazas suficientes todas las noches solicitadas. Cada grupo mantiene su reserva y hoja. Las altas nuevas siguen reservando la privada completa. La migración 031 agrega el vínculo del traslado compartido. Respalda la carpeta de datos con Atatau cerrado antes de instalar.
- En **Nueva reserva**, escribe la tarifa por noche del canal, incluso si tiene centavos. **Total a cobrar (Bs)** propone el boliviano más próximo para toda la estadía. Por ejemplo, 15 noches de Bs 152,53 dan un importe de referencia de Bs 2.287,95. Se propone Bs 2.288 y puedes elegir Bs 2.287 o escribir otro total entero. La hoja conserva el total acordado y Caja registra el dinero cuando se cobra. Las noches se reparten en bolivianos enteros, con el sobrante en las primeras noches.
- El ajuste del total está disponible con tarifa común y sin abonos. Para una reserva anterior con centavos, activa **Redondear el total de esta reserva anterior** o elige pagar la estadía completa. Las cuentas separadas por habitación, las estadías con incorporaciones y las tarifas especiales por fecha conservan sus importes y el redondeo al cobrar. Antes de instalar la migración 032, cierra Atatau y respalda toda la carpeta de datos.
- Talonario editable en **Configuración → Tarifas sugeridas → Talonario**, por habitación, PAX y desayuno. Para reservas nuevas se sugiere la tarifa específica del canal, luego la del talonario sin desayuno y finalmente la base de la habitación, según disponibilidad. En una reserva nueva de un cuarto con desayuno todos los días, se puede aplicar la tarifa con desayuno del talonario de forma explícita. Recepción puede escribir el importe acordado por noche para todo el grupo. El talonario empieza vacío para cargar importes verificados.
- Hojas de consumo conjuntas o individuales con hospedaje por noche, cargos de servicios, abonos parciales, saldo y registro del medio de pago y del usuario. Los importes individuales reparten la tarifa del grupo de forma que la suma sea exacta.
- Las reservas pendientes se muestran con borde discontinuo y fondo transparente. Al terminar el día de llegada en Bolivia, Atatau marca como **No show** las reservas pendientes o confirmadas sin entrada registrada. Libera todas sus noches, habitaciones y camas. Puedes consultar la reserva y la hora del registro en **Reservas → No show**. Los abonos y las hojas se conservan.
- Si los huéspedes sí llegaron, el superadministrador puede abrir la reserva en **Reservas → No show → Ver → Revertir No show** y confirmar la llegada. Atatau comprueba que las plazas originales estén disponibles en esas fechas. Conserva las hojas y sus abonos, y marca la reserva **En casa** o **Salida registrada** si la fecha de salida ya pasó.
- En las reservas confirmadas, el naranja indica noches pagadas, el amarillo indica saldo y el gris indica noches sin tarifa o sin cargo.
- Al registrar una entrada, activa el pago completo del hospedaje y elige **A/C CAMILO** si el huésped ya pagó al intermediario. Usa la tarifa acordada en Bs. La reserva se muestra en fucsia y la hoja indica hospedaje cubierto por Camilo, sin deuda por ese importe. Los servicios y consumos adicionales se pagan por separado.
- El botón de la hoja en el calendario se vuelve rojo cuando cualquier huésped de esa reserva tiene cargos pendientes. Incluye hospedaje y consumos; una reserva de Camilo solo lo activa por cargos adicionales sin cubrir. El aviso se actualiza al registrar, editar, anular o reembolsar abonos.
- **Caja → Caja del turno → A/C CAMILO** muestra a todos los roles el estimado mensual y las reservas que lo componen, por mes de registro del importe. Suma importes vigentes en Bs, sin convertir dólares ni mezclarlos con ingresos recibidos. Es un estimado bruto: no descuenta liquidaciones ya recibidas de Camilo. Una corrección o anulación del registro actualiza el estimado. No se permite registrar un reembolso desde Caja por un importe que sigue a cargo del intermediario.
- **Novedades** funciona como chat grupal con nombres, colores y respuestas. La conversación visible abarca ayer y hoy en hora de Bolivia. Puedes consultar otras secciones durante la misma sesión y volver al borrador con su texto, referencias y respuesta. Los pendientes de otras fechas se pueden consultar y resolver desde el panel lateral.
- Al pulsar **Registrar llegada**, la reserva guarda el usuario que recibió a los huéspedes y la fecha y hora del registro. Las llegadas anteriores a esta función quedan sin ese dato.
- En **Reservas**, completa la entrada y la salida antes de seleccionar **Ninguno**, **Todos** o **Elegir días** en Desayunos. La cantidad marca las primeras mañanas y puedes cambiar cualquier fecha. Se muestran los días con y sin desayuno. El plan es común a los huéspedes de la reserva y elegirlo mantiene el precio. Al alargar la estadía, **Todos** incluye las nuevas mañanas y una selección por fecha mantiene solo las indicadas.
- **Desayunos** muestra las personas confirmadas y pendientes para la mañana consultada. Cuenta una por huésped la mañana posterior a cada noche elegida, incluida la salida. Omite cancelaciones y ausencias registradas como No show.
- **Pagar estadía completa** está disponible al crear o abrir una reserva y en cualquier hoja con saldo de hospedaje. Suma todas las noches y descuenta los abonos previos; excluye servicios y consumos. En la reserva cubre toda la reserva y en una hoja individual solo esa cuenta. Permite cobrar antes de la llegada, durante la estadía o al salir. Se elige un medio de pago y se registra un solo movimiento de Caja (A/C CAMILO pasa al estimado).
- Al registrar una llegada, puedes cobrar el saldo completo del hospedaje con un solo pago. En una reserva pendiente, **Confirmar y registrar llegada** permite hacerlo en el mismo paso. La hoja muestra un comprobante de estadía y Caja del turno recibe un solo movimiento. Las hojas individuales muestran cuánto les corresponde del mismo pago.
- **Hojas de consumo** separa habitaciones privadas y dormitorios. Cambia de habitación mediante las pestañas encima de la tabla o consulta todas las habitaciones del tipo elegido. También puedes filtrar por huésped, número de reserva y mes. En cada mes aparecen las hojas con noches, servicios o abonos en ese período.
- La hoja muestra total, abonos y saldo junto a los datos de la reserva. El filtro **Con saldo** reúne los cargos pendientes. El importe y el estado se distinguen en rojo hasta cubrir el saldo.
- Desde **Detalle de cargos** puedes agregar servicios, abonar una partida y consultar sus abonos. Los comprobantes de estadía y las devoluciones tienen un acceso junto a los cargos. En pantallas estrechas, cada cargo muestra los importes y acciones sin desplazamiento horizontal.
- En una reserva puedes elegir una hoja por huésped o una cuenta conjunta a nombre de la persona encargada. Si dejas el encargado vacío, se usa el titular de la reserva.
- En una estadía **En casa** de un solo cuarto con hoja conjunta, abre la reserva y pulsa **Separar huéspedes y cuenta**. Selecciona a quiénes les corresponde la nueva hoja y la primera noche de la separación. Puedes mantenerlos en la misma habitación o trasladarlos a otra. Confirma la tarifa nocturna de cada parte y escribe cuánto del abono de las noches pendientes pasa a la nueva hoja, incluido cero si corresponde. El formulario muestra el rango permitido y los saldos de hospedaje antes de confirmar. Las noches anteriores y los consumos ya registrados quedan en la hoja original. Caja conserva el cobro original.
- Desde cualquiera de las reservas vinculadas, **Editar** permite consultar la llegada, modificar los datos y ajustar la salida. **Alargar estadía** añade noches a esa cuenta con una nueva tarifa y comprueba que las plazas estén libres. Puedes volver a separar los huéspedes que aún están en esa parte de la estadía. Se conserva la llegada registrada y se rechaza acortar la salida si eso elimina noches con abonos, traspasos o cambios registrados. Si un cobro financió una hoja vinculada, la parte transferida queda protegida al corregir, anular o reembolsar. Antes de actualizar, respalda `%LOCALAPPDATA%\HostelAtatau\data` con Atatau cerrado. La migración 030 conserva las divisiones y abonos de la versión anterior.
- **Caja del turno** registra automáticamente los abonos de servicios de recepción y los cobros de hospedaje. **Caja Pub** recibe las ventas cobradas en el Pub y los abonos de sus consumos cargados a huéspedes. En **Caja**, todos los roles pueden registrar ingresos y egresos del día en la caja correspondiente. Las ventas registradas desde Inventario Pub se contabilizan automáticamente. El movimiento conserva el turno y el nombre de quien lo registró. La vista **Egresos** muestra el detalle del período para el medio seleccionado.
- Para cobrar en dólares o euros en una hoja de consumo o directamente en la reserva, elige la moneda e ingresa el efectivo recibido. La pantalla muestra la cotización aplicada, el equivalente y el vuelto en Bs. En **Tipos de cambio**, el dólar usa el BCB vigente o su respaldo de Configuración. El euro se obtiene en la columna de bolivianos por EUR de la tabla del BCB. Se muestra la fecha publicada y se aplica la última cotización guardada con cuatro decimales. Administración puede guardar un respaldo manual para cuando aún no haya datos del BCB.
- Si el saldo tiene centavos, en la reserva, la hoja o una venta directa del Pub elige **Exacto**, **Abajo** o **Arriba**. Por ejemplo, para Bs 217,40 puedes cobrar Bs 217 o Bs 218. Al redondear el cargo completo se registra el ajuste y se cubre el saldo. Para corregir un cargo ya redondeado, anula su abono y vuelve a cobrarlo.
- En un adelanto o abono parcial puedes escribir el importe o redondearlo. Solo se descuenta lo recibido. Por ejemplo, si escribes Bs 217 como abono de una deuda de Bs 217,40, quedan Bs 0,40. Para saldar la deuda con Bs 217, deja el importe completo y pulsa **Abajo**. Los reembolsos y los movimientos manuales de caja también permiten redondear su importe.
- Al pagar en dólares o euros, puedes ingresar el efectivo exacto o elegir **Redondear abajo** y **Redondear arriba** para usar unidades enteras. Si el equivalente supera el importe del cobro, se calcula el vuelto en Bs. Si eliges el entero inferior, la diferencia en Bs queda pendiente.
- En pagos en dólares o euros, el formulario muestra la conversión de referencia. Puedes aceptar un equivalente acordado en bolivianos enteros y elegir cómo redondear el vuelto. Al cubrir todo el saldo del cargo, también puedes redondear ese saldo. Caja registra el vuelto efectivo y conserva el equivalente de referencia y el acordado. Si anulas el pago, se revierte su ajuste del cargo.
- En **Caja → Caja Chica**, el superadministrador registra el fondo inicial. Después, recepción y administración pueden **Registrar ingreso** o **Registrar egreso** de efectivo en Bs con un concepto. El historial muestra los importes, el responsable y las anulaciones. Las entradas y salidas se acumulan entre turnos. El saldo disponible también se usa para dar vuelto, y el sistema bloquea un egreso si supera ese saldo. Para actualizar una instalación, respalda primero su carpeta de datos con Atatau cerrado. La migración 025 conserva los movimientos anteriores.
- Las pestañas **Dólares** y **Euros** muestran por separado el efectivo recibido y el abono aplicado en Bs. El vuelto aparece como egreso en **Efectivo** de la caja del turno o en el historial de **Caja Chica**. La anulación revierte ambos movimientos. Los reembolsos de estos cobros se entregan en efectivo en Bs.
- **Transferencia** reúne QR, tarjeta, transferencia y otros medios, al importe base.
- En **Turnos**, administración ajusta el inicio y fin de cada horario semanal. El turno de Caja se registra con el primer movimiento y mantiene sus horas al volver a iniciar sesión. Los movimientos fuera de horario se agrupan por persona y día de Bolivia, y aparecen como **Fuera de horario**. **Historial de turnos** muestra los registros con movimientos y su hora de cierre.
- **Convertir tarifa de USD a Bs** consulta el tipo de cambio oficial del BCB al activar la casilla. Puedes aplicar el equivalente a una reserva, una extensión o el talonario. Si el BCB no responde, se usa el último dato oficial guardado mientras esté vigente. Cuando falta una cotización vigente, se usa el respaldo de **Configuración → Tipo de cambio para hospedaje**, si administración lo guardó. El importe aplicado se redondea al centavo y se guarda en bolivianos.
- **Inventario Pub** muestra tarjetas con foto, precio por unidad y stock. Con **Vender** o **Cargar a huésped**, elige las unidades y revisa el subtotal y el stock restante. La venta a cuenta descuenta el stock y agrega el cargo a la hoja seleccionada de un huésped alojado. Caja Pub registra el ingreso al cobrar el cargo. El historial conserva las unidades y el precio de cada venta.
- Administración gestiona productos y categorías con el lápiz y el basurero. **Baja de stock** ajusta las existencias del producto. **Eliminar producto** lo retira del catálogo y conserva sus ventas, movimientos y cargos anteriores. La alerta de reposición usa un mínimo configurable, con 3 unidades por defecto. Cada foto se guarda en SQLite con hasta 800 px y 200 KiB después de comprimirla.
- En la hoja de consumo, abre **Acciones** junto al servicio. El lápiz **Editar** permite corregir la fecha, el nombre, el detalle y el precio de un servicio manual. El billete **Abonar** registra un pago y el basurero **Eliminar** muestra cómo quedará el saldo antes de confirmar. La eliminación guarda el motivo y quién la hizo.
- Si el servicio tiene abonos, abre **Gestionar abonos**. Puedes anular un abono registrado por error o reembolsar el dinero recibido antes de eliminar el cargo. En un consumo del Pub, **Eliminar** también devuelve las unidades al inventario. Si la venta era para otra hoja, regístrala en la hoja correcta desde Inventario Pub.
- **Auditoría** permite a administración consultar el usuario, la hora local y los valores anterior y nuevo de reservas, llegadas, cambios de habitación y fechas, cancelaciones, consumos, abonos y movimientos de caja. Los registros históricos conservan la información que se guardaba en su momento.

## Reglas de operación

**PAX** significa personas. Una reserva de 3 PAX es una reserva para tres personas; no define por sí misma cómo pagan. La modalidad de cuenta se elige por separado.

La estadía usa `[entrada, salida)`: entrada el 1 y salida el 5 equivale a cuatro noches. Otra reserva puede entrar el 5. Una privada con una persona ocupa la habitación completa aunque su capacidad sea dos. En un dormitorio se selecciona exactamente una cama por persona.

Para reservar varios cuartos, abre **Nueva reserva → Reserva de grupo**. Escribe el nombre de la persona encargada y elige las fechas comunes. En **Agregar habitación o dormitorio**, selecciona cada cuarto disponible. Indica cuántas personas van en cada privada y elige las camas en cada dormitorio. Los nombres de los huéspedes son opcionales.

En **Hojas de consumo del grupo**, elige **Una hoja conjunta** o **Una hoja por habitación o dormitorio** al crear la reserva. Con una hoja conjunta, puedes fijar una tarifa total por noche y registrar un adelanto al guardar. Con hojas por habitación, indica el importe por noche para cada cuarto. Después de guardar, abre la reserva para ver su PAX, tarifa y saldo por habitación. Usa **Abrir hoja** junto al cuarto para registrar sus servicios y pagos, incluidos adelantos. Todos los cuartos conservan el número y el titular de la reserva grupal.

Para un grupo ya registrado, abre **Reservas**, pulsa **Editar** y elige **Separar hojas por habitación**. Reparte la tarifa nocturna original y elige un cuarto para cada consumo existente. Los abonos y devoluciones de consumo se conservan. Los abonos de hospedaje registrados requieren conciliación antes de separar la cuenta.

Al ampliar la estadía o ajustar la tarifa de un grupo con hojas por habitación, el importe total de las noches afectadas se reparte en proporción a las tarifas base. Si todas son cero, se reparte según PAX. El sistema conserva cada abono y valida el saldo de su propia hoja. La modalidad se decide al crear la reserva. Antes de instalar una versión con la migración 028, respalda los datos con Atatau cerrado.

Desde **Hojas de consumo**, abre una hoja, elige **Abonar** en la fila de la noche o servicio y registra importe, fecha y medio de pago. **A/C** suma los abonos activos del cargo. Cualquier rol puede anular un abono incorrecto desde su historial. Las noches con abonos vigentes deben conservarse en el rango y mantienen la tarifa acordada.

Al cobrar con **tarjeta**, se calcula el 5 % de comisión sobre la base elegida. **Redondear total con tarjeta** ajusta la comisión a la diferencia entre el total elegido y la base. El total debe cubrir como mínimo la base. La hoja y la caja contabilizan la base, con la comisión por separado. Esta regla también aplica a las ventas del Pub y los ingresos manuales. Los cobros nuevos por QR se registran por el importe base.

En **Hojas de consumo**, todos los roles pueden registrar abonos y devoluciones. Todos los roles pueden corregir abonos activos sin reembolsos. Desde el cargo, abre **Gestionar abonos**. Corregir solo el medio, por ejemplo de efectivo a QR, actualiza Caja en el turno del cobro original y deja constancia de quién hizo el cambio. Si se corrige el importe o la fecha, el abono anterior queda anulado y se registra su reemplazo. Todos los roles pueden anular abonos conservando su historial.

El cobro rápido de entrada muestra quién cobró en el comprobante y en las noches afectadas. Desde el comprobante o el historial de un abono se puede registrar un **reembolso parcial o total** con motivo. La hoja guarda el importe, la fecha, el motivo y la persona que lo registró. La devolución se registra como egreso por el medio original en Caja del turno o Caja Pub, según el cargo, y reduce lo abonado en la hoja. Los reembolsos de un cobro de estadía se aplican desde sus últimas partidas. El cobro conserva su historial y admite devoluciones adicionales hasta agotar el importe.

Una reserva nueva del canal **Sin reserva / directo** con llegada hoy ofrece **Registrar entrada** en el mismo formulario. También puedes cobrar el hospedaje en ese paso o elegir **Aún no, guardar pendiente** si el huésped todavía no llegó. Para otros canales y fechas, las reservas confirmadas y pendientes apartan disponibilidad y permiten registrar la llegada aparte.

El calendario muestra las fechas reservadas incluso después de registrar la salida, para conservar el historial. Si alguien sale antes, ajustar la fecha de salida al registrar ese cambio. Las reservas canceladas liberan disponibilidad, conservando sus huéspedes y hojas. Los contadores muestran PAX **asignados por fecha**, incluyendo reservas confirmadas; no sustituyen el estado de check-in.

Si se marcó una salida por error, abre **Reservas → Editar → Revertir salida**. Si la fecha de salida ya pasó, confirma la fecha nueva y la tarifa de las noches adicionales. Atatau comprueba la disponibilidad antes de alargar la reserva. Los cobros ya registrados permanecen en la hoja.

Atatau registra automáticamente la salida de los huéspedes que siguen **En casa** desde el día siguiente a la fecha prevista, si la estadía no se alargó. Si el sistema estaba cerrado, procesa las salidas al abrirlo. La salida se asigna al turno programado que cubre las **12:00 de Bolivia de la fecha prevista** y se ve en **Caja del turno → Historial de turnos → Salidas del turno**. Si no hay un turno identificable, la reserva indica que la salida está sin turno asignado. Antes de instalar una versión con la migración 026, respalda la carpeta de datos con Atatau cerrado.

En una reserva activa, **Ampliar huéspedes** permite agregar a una persona desde el día en que se incorpora hasta la salida prevista. Elige una plaza en un cuarto de la misma reserva e indica la tarifa adicional por noche, que puede ser cero. El calendario ocupa la cama desde esa fecha y la hoja conserva los abonos anteriores. En modalidad individual, el nuevo huésped tiene su propia hoja con cargos desde su incorporación.

Si un huésped pide otra cama del mismo dormitorio después de la entrada, abre **Reservas → Editar**, desmarca la cama anterior, marca la nueva y pulsa **Guardar cambios**. El cambio se aplica desde la noche de hoy. El calendario libera la cama anterior desde esa noche y conserva las noches ya ocupadas. Las camas reservadas durante las noches que quedan aparecen bloqueadas. Si hay un traslado de habitación programado, la selección se aplica hasta el traslado.

En una reserva de un solo cuarto sin huéspedes incorporados, **Cambiar de habitación** conserva las noches anteriores en el calendario y ocupa el destino desde la fecha elegida. **Alargar en otra habitación** agrega noches a la misma reserva y conserva la hoja. En **Hojas de consumo → Ajustar tarifa de hospedaje** puedes fijar el importe por noche de un rango. Los abonos permanecen aplicados y el sistema bloquea una reducción por debajo de lo abonado.

En Windows, abre una reserva y despliega **Escanear documento → Iniciar escaneo**. Coloca una página en el cristal. Puedes revisar y descargar la imagen JPEG desde Atatau. La vista previa dura hasta cerrar el formulario y el archivo no se adjunta a la reserva. Para la HP Smart Tank 580, instala el controlador de escaneo que ofrece HP y comprueba que Windows detecta el dispositivo mediante WIA. [Controlador para HP Smart Tank 580](https://support.hp.com/lamerica_nsc_cnt_amer-es/document/ish_7439236-7477364-16)

El PAX original y la modalidad de cuenta quedan fijos en la edición general. Al reducir la capacidad de un dormitorio solo se retiran camas sin reservas actuales o futuras y se conservan sus asignaciones históricas. Una privada puede reducirse hasta la capacidad que requieran sus reservas actuales y futuras. El tipo de habitación queda fijo. Para inhabilitar una habitación, cierra, cancela o reubica primero sus reservas activas.

Las personas acompañantes sin nombre se guardan como `Acompañante 2`, etc. Falta acordar con el hostel los datos personales obligatorios y su edición posterior.

## Roles

| Acción | Recepcionista | Administradora | Superadministrador |
| --- | --- | --- | --- |
| Calendario, reservas, hojas y novedades | Sí | Sí | Sí |
| Registrar devoluciones desde las hojas de consumo | Sí | Sí | Sí |
| Habitaciones y plataformas | Consulta | Gestiona | Gestiona |
| Crear/activar/desactivar recepcionistas | No | Sí | Sí |
| Editar nombre, usuario y color de recepcionistas | No | Sí | Sí |
| Crear/activar/desactivar administradores y superadministradores | No | No | Sí |
| Consultar el turno propio y registrar ingresos y egresos manuales del día | Sí | Sí | Sí |
| Consultar turnos del equipo, auditoría y configurar el cambio de hospedaje | No | Sí | Sí |
| Ver cuaderno mensual | No | Sí | Sí |
| Corregir o cancelar reservas; corregir o anular movimientos, cargos y abonos | Sí | Sí | Sí |
| Consultar Inventario Pub y registrar ventas | Sí | Sí | Sí |
| Gestionar productos y categorías del Pub y registrar entradas o bajas de stock | No | Sí | Sí |

Solo el rol superadministrador ve las cuentas y novedades de ese nivel. Los demás roles ven los movimientos compartidos necesarios para operar, con la identidad del superadministrador protegida. Administración puede editar su propio perfil y gestionar las cuentas de recepción.

Nadie puede desactivar su propio usuario. Solo el superadministrador puede cambiar contraseñas en **Configuración → Equipo de Atatau**. Al guardar, se cierran las sesiones de la cuenta actualizada. En el inicio de sesión, cualquier usuario puede mostrar u ocultar la contraseña que está escribiendo.

## Datos y respaldo

La base es `atatau.sqlite` dentro de `%LOCALAPPDATA%\HostelAtatau\data` en el paquete de Windows o `backend/data/` en desarrollo. También pueden existir archivos `-wal` y `-shm`. **Detén la aplicación antes de copiar toda la carpeta de datos** a una ubicación de respaldo. Para restaurar, detén la aplicación y recupera la carpeta completa. Mantén el respaldo fuera de Git.

SQLite conserva los registros sin una fecha de vencimiento. Con las páginas de 4096 bytes de este sistema, su límite teórico ronda los 17,5 TB. En recepción importa el espacio libre del disco y el volumen que se carga en cada pantalla. Una prueba local con 1.000 reservas ficticias, 3 huéspedes, 2 noches, 2 abonos y una novedad por reserva añadió aproximadamente 0,66 MB a SQLite. El tamaño real depende de la cantidad y el contenido de los registros. [Límites oficiales de SQLite](https://sqlite.org/limits.html)

Antes de arrancar esta versión sobre una base existente, haz ese respaldo. La migración 011 incorpora horarios semanales y reembolsos. La migración 012 incorpora categorías del Pub y deja los productos existentes en **Sin categoría**. La migración 013 guarda las plazas asignadas por cuarto en las reservas de grupo. La migración 014 añade fecha, plaza y tarifa para los huéspedes incorporados y conserva las asignaciones originales.

La migración 015 registra traslados por fecha sin cambiar los identificadores de reservas, hojas ni abonos.

La migración 016 añade fotos y alertas al catálogo del Pub y vincula sus ventas a cuenta con hojas existentes. El respaldo de la carpeta `data` incluye las fotos.

La migración 017 habilita eliminar productos del catálogo y conserva los identificadores referenciados por ventas, fotos existentes y cargos. Antes de instalarla sobre una base existente, cierra Atatau y respalda toda la carpeta de datos.

La migración 018 conserva las anulaciones de consumos del Pub. La 019 habilita A/C CAMILO en los registros de hospedaje y conserva los cobros, aplicaciones y devoluciones existentes. Antes de actualizar recepción, detén Atatau y respalda toda la carpeta de datos.

Por defecto la aplicación escucha en `127.0.0.1`. El acceso desde otras computadoras se activa con la configuración opcional de Radmin VPN descrita arriba. Se usa la zona horaria `America/La_Paz` y fechas ISO sin hora para las estadías. La moneda de los gastos de novedades se asume bolivianos; confirmar al definir consumos.

## Validación

```powershell
npm test
npm run check
npm run build
```

Las pruebas usan SQLite en memoria y HTTP real: cruces, límites de fechas/capacidad, atomicidad, cuentas compartidas e individuales, roles, bloqueo de usuarios, plataformas históricas, novedades y control de origen. No tocan los datos reales.

## Siguientes decisiones

1. Definir reglas de descuentos y arqueo por turno.
2. Confirmar habitaciones reales, camas, moneda y datos requeridos por huésped.
4. Añadir bloqueo de camas por mantenimiento, copias automáticas y recuperación de contraseña.

Consultar `AGENTS.md` antes de continuar y registrar cambios importantes en `docs/CAMBIOS.md`. Las decisiones de arquitectura están en `docs/ARQUITECTURA.md`.

Referencias del stack: [React con Vite](https://react.dev/learn/build-a-react-app-from-scratch), [requisitos de Vite](https://vite.dev/guide/), [SQLite integrado en Node.js 22](https://nodejs.org/download/release/latest-jod/docs/api/sqlite.html).

## Correcciones de caja y reservas

Recepción, administración y superadministración pueden crear, editar, cambiar fechas y hora de llegada, cancelar y reactivar reservas, además de registrar entradas, salidas, ampliaciones, traslados, cobros y devoluciones. Todos pueden ajustar tarifas y corregir o anular cargos, abonos y movimientos manuales. Se conservan las validaciones de disponibilidad, importes y auditoría. Cancelar retira la reserva del calendario y libera su disponibilidad, manteniendo sus huéspedes, hojas y pagos. No equivale a borrarla definitivamente; recepción no dispone de borrado físico.

Caja muestra la privada o el dormitorio y sus camas en los movimientos asociados a reservas, incluidos reembolsos y A/C CAMILO. En grupos y traslados muestra los lugares de la reserva sin duplicar camas. Los movimientos manuales y ventas directas del Pub no tienen alojamiento asociado. **Abrir hoja** permite revisar el cobro; desde allí se puede anular un abono A/C CAMILO incorrecto. Para retirar también la reserva de prueba, cancélala por separado. Ambas anulaciones conservan el historial.

Todos los roles pueden **Editar** movimientos manuales activos desde Caja, conservando autor y turno originales, o **Anular**. Los cobros automáticos se corrigen desde su hoja, para mantener coherentes los saldos. No se ofrece borrado físico ni limpieza masiva de producción.

Si Atatau ya está abierto, otro doble clic en Atatau.exe vuelve a abrir la recepción y no inicia un segundo servidor. Si se encuentra una instancia anterior iniciada por separado, el ejecutable la reconoce cuando es compatible y la deja funcionando al salir del iniciador. Para actualizar desde una versión antigua, cierra primero esa versión; si el puerto está ocupado por otro programa, Atatau avisa sin modificar su base.
