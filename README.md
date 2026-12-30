# TaListo! · Fase 1 — Agenda del profesional

Next.js + Supabase + Vercel.

## Qué incluye esta fase

- **Registro y login** (profesional o cliente), con confirmar contraseña, ojo para mostrarla y recuperación por email.
- **Agenda** por día y por semana. Turnos puntuales y **horarios fijos** que se repiten (ej. Grupo Gamma lun-mar-mié 9 a 17). Un horario fijo se puede suspender un día puntual.
- **Sin turnos cruzados**: la base de datos no deja guardar dos turnos superpuestos.
- **Clientes** con color, teléfono, notas y **varias direcciones** (con pin en el mapa, búsqueda y botón "Estoy acá"). En la ficha se ven los horarios acordados, los próximos turnos y el historial.
- **Mapa del día**: los trabajos del día numerados en orden, botones para ir con Google Maps o Waze y "ruta del día". También un mapa con todos los clientes.
- **Perfil**: nombre público, bio, WhatsApp, **zona de trabajo** (departamentos, barrios, km), **servicios y tarifas**, **días y horario de trabajo**.
- **Relevamientos**: visitas para ver el trabajo que pide el cliente, con horario flexible (no bloquea la agenda) y una ficha con notas, medidas, materiales, fotos, horas y costo estimado. Pestaña **Relevar** con pendientes, relevados y presupuestados.
- **Órdenes de empresa** (ej. Grupo Gamma): tickets con código de cliente, código Bykom y nº de ticket, dirección del cliente de la empresa (no se guarda en tus clientes), detalle de lo realizado, acondicionamientos y MOE de a medio; precio editable por planilla, cierre de planilla editable por cliente y planilla .xlsx de liquidación.
- **Admin**: precio de la visita técnica (UYU 1.500) y comisión (UYU 200) editables, duración de la visita, verificar y suspender profesionales.
- La función `horarios_disponibles` ya calcula los huecos libres de cada profesional (la usa la Fase 2 para las reservas).

## Pasos

### 1. Supabase (proyecto NUEVO, no el de Metabia)

1. En supabase.com creá un proyecto nuevo llamado `talisto`.
2. **SQL Editor → New query**: pegá todo `supabase/01_talisto_fase1.sql` y tocá **Run**. Después hacé lo mismo, en orden, con `supabase/02_relevamientos.sql`, `supabase/03_ordenes_empresa.sql`, `supabase/04_trabajos_finanzas.sql`, `supabase/05_planes.sql`, `supabase/06_empresas.sql`, `supabase/07_seguridad.sql`, `supabase/08_tickets.sql`, `supabase/09_proveedores.sql`, `supabase/10_stock.sql`, `supabase/11_operacion.sql`, `supabase/12_monedas_comisiones.sql`, `supabase/13_ruta_tickets.sql`, `supabase/14_comprobantes_ia.sql`, `supabase/15_inteligencia_compras.sql`, `supabase/16_ordenes_ia_cierres.sql`, `supabase/17_codigo_bykom.sql`, `supabase/18_listas_pdf_ia.sql`, `supabase/19_match.sql`, `supabase/20_match_primero.sql`, `supabase/21_match_urgencias.sql`, `supabase/22_equipo_pro.sql`, `supabase/23_whatsapp_cotizaciones.sql`, `supabase/24_cotizar_app.sql`, `supabase/25_stock_tickets.sql`, `supabase/26_calificaciones.sql`, `supabase/27_match_automatico.sql`, `supabase/28_datos_legales.sql`, `supabase/29_paises_localidades.sql` y sus localidades `supabase/29_localidades_1.sql`, `supabase/29_localidades_2.sql` y `supabase/29_localidades_3.sql`, `supabase/30_multidia_agenda.sql` y `supabase/31_roles_sin_importes.sql` (el 03 agrega la dirección propia de los relevamientos; el 04 los trabajos B2B con tiempo y materiales, presupuestos, Mis gastos y los datos del negocio; el 05 los planes Free, Pro y Business con sus límites; el 06 la empresa Business con cuentas del equipo, roles e invitaciones; el 07 el refuerzo de seguridad; el 08 los tickets y rutas del equipo; el 09 los proveedores, sus listas de precios y las órdenes de compra; el 10 el stock de la empresa, del equipo y de cada trabajo; el 11 los avisos, el cierre de los trabajos en el lugar, los pedidos de cotización y los remitos; el 12 los presupuestos en pesos, dólares o mixtos y las comisiones por venta; el 13 la ruta de los tickets: generar ticket desde el presupuesto, pedidos de materiales que aprueba Stock y el seguimiento con historial; el 14 la lectura de comprobantes con IA; el 15 la inteligencia de compras: historial de precios, comparador de proveedores y alertas; el 16 las órdenes de trabajo leídas con IA y el cierre de planillas por cliente; el 17 el código Bykom de los tickets; el 18 las listas de precios en PDF leídas con IA; el 19 TaListo! Match: solicitudes, visitas técnicas cobradas por Mercado Pago, liquidaciones, devoluciones, reclamos y registro de actividad; el 20 "el primero disponible": pedidos pagos en el mapa de los técnicos Pro y Business; el 21 la tarifa de urgencia y el horario normal; el 22 el equipo de colaboradores también para Pro; el 23 los pedidos por WhatsApp, las cotizaciones de visita, el nuevo cobro y el cobro por Abitab; el 24 las cotizaciones también en los pedidos de la app; el 25 los materiales del stock reservados en cada ticket, procesados ítem por ítem y con devolución; el 26 la calificación de 0 a 10 con promedio de las últimas 10; el 27 la tarea automática de Match cada minuto, 20 minutos para pagar y solo los rubros con técnicos; el 28 el responsable y el correo de contacto de las páginas legales; el 29 los países de Latinoamérica con sus regiones y localidades, y la ubicación de cada cuenta; el 30 el registro en la agenda de cada día trabajado de un trabajo multi día y la continuación pendiente de coordinar; el 31 los roles sin importes: el encargado carga tickets con puestas, MOE y materiales sin ver ni poner precios). Todos se pueden volver a correr sin problema.
3. **Authentication → URL Configuration**:
   - Site URL: `https://www.talisto.lat` (para probar en tu PC podés usar `http://localhost:3000`).
   - Redirect URLs: `https://www.talisto.lat/**`, `https://talisto.lat/**` y `https://talisto-ashen.vercel.app/**` (y `http://localhost:3000/**` mientras pruebes en tu PC; después sacalo).
   - **Seguridad recomendada** (Authentication → Sign In / Providers y → Policies o *Password security*):
     - *Confirm email* prendido (nadie entra con un email que no es suyo).
     - Contraseña mínima de 8 caracteres y, si tu plan lo permite, *Leaked password protection*.
     - *Secure email change* prendido.
     - Apagá los proveedores que no usás (teléfono, Google, etc.).
4. **Project Settings → API**: copiá la *Project URL* y la *anon / publishable key*.

### 2. Proyecto en tu PC

```bash
cd talisto
copy .env.local.example .env.local      # en Windows (en Mac/Linux: cp)
# abrí .env.local y pegá la URL y la key
npm install
npm run dev
```

Abrí http://localhost:3000 (necesitás Node 20.9 o más nuevo).

### 3. Hacerte admin

Registrate en la app y después corré en el SQL Editor:

```sql
update public.perfiles set es_admin = true where email = 'TU_EMAIL';
```

En **Perfil** te aparece el botón **Admin** (o entrá a `/admin`).

### 4. Publicar en Vercel

- Repositorio: `github.com/santiagoguerramunoz/talisto` (privado)
- Proyecto Vercel: `talisto` (equipo gstudiosoft1) → https://www.talisto.lat (dominio propio, comprado en Vercel; talisto.lat redirige a www, y https://talisto-ashen.vercel.app sigue andando)
- Variables en Vercel (Settings → Environment Variables): `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

### 5. Planes y Mercado Pago

- **Free**: agenda, relevamientos, clientes B2B y B2C, mapa y rutas; trabajos B2B de hasta 2 empresas y 6 planillas Excel por mes. Sin presupuestos, Mis gastos ni logo / datos del negocio.
- **Pro**: todo, con equipo de hasta 2 colaboradores. **Business**: Pro + más colaboradores (5 por defecto), Stock, Seguimiento, Comisiones e Inteligencia de compras.
- **Cómo armar el equipo (Pro o Business)**: Perfil → Espacio de trabajo → *Armar mi equipo* (Business: *Crear mi empresa*). Después, en *Mi empresa*: **Invitar** (con email o con QR) y elegir los roles. La persona abre el link o escanea el QR, entra o crea su cuenta y toca *Unirme*. Cambia entre *Personal* y la empresa desde Perfil → Espacio de trabajo.
- Roles de fábrica (editables): **Administración** (agenda, clientes, relevamientos, agendar tickets, presupuestos, importes y gastos; no trabaja tickets), **Producción** (trabajar en sus tickets, sin ver importes) y **Ventas** (clientes, relevamientos y presupuestos). Roles y cuentas se pueden bloquear. Pro arranca con **Ayudante** (trabajar en sus tickets) y **Administración**, y el profesional define los roles de cada colaborador; los permisos de Stock, Seguimiento y Comisiones solo corren en Business.
- **Cupo de colaboradores** (SQL 22): Pro 2 y Business 5 por defecto (se cambian en /admin). A una cuenta en particular le das más (o menos) en **/admin → Plan → Colaboradores**, sin tocar su plan ni cómo lo paga. Si un equipo tiene más colaboradores activos que su cupo (por ejemplo, pasó de Business a Pro), entran los primeros que se sumaron y el resto queda *Fuera del cupo* hasta que se libere lugar. Pruebas: `supabase/pruebas/22_equipo_pro_pruebas.sql` (7 grupos, no guarda nada).
- Al correr `05_planes.sql` las cuentas admin quedan en Business sin vencimiento. A los demás les regalás el plan desde **/admin → Plan** (sin vencimiento o hasta una fecha). Los precios y los límites de Free también se editan en /admin.
- Para cobrar la suscripción mensual con Mercado Pago, cargá en Vercel (las pegás vos, no las compartas):
  - `MP_ACCESS_TOKEN`: Mercado Pago → Tus integraciones → tu aplicación → Credenciales de producción → Access Token.
  - `SUPABASE_SERVICE_ROLE_KEY`: Supabase → Project Settings → API Keys → `service_role` (secreta: solo en Vercel).
  - `MP_WEBHOOK_SECRET` (recomendada): la clave secreta que te da Mercado Pago al configurar el webhook.
  - En Mercado Pago → Tus integraciones → Webhooks, URL de producción `https://www.talisto.lat/api/mercadopago/webhook` con los eventos **Planes y suscripciones** y **Pagos** (Pagos es para TaListo! Match).
  - `CRON_SECRET` (opcional): ya no hace falta. Desde el SQL 27 la tarea de Match corre cada minuto dentro de Supabase y la app la reconoce con una llave que se genera sola en la base.
  - Después de cargar las variables, hacé **Redeploy** en Vercel. Hasta entonces el botón de suscribirse dice "Muy pronto".

### 6. Tickets y rutas del equipo (Business)

- **Administración** (o quien tenga *Agendar tickets* / *Agenda*) crea el ticket B2B o el turno y elige **Asignado a**. En una empresa, dos personas pueden tener trabajos a la misma hora.
- **Producción** ve **Tickets**: sus trabajos del día en el orden de la ruta, con dirección, Ir / Waze / Llamar, lo que hay que hacer y los materiales, **sin importes**. Toca **Iniciar** al llegar y **Finalizar** al terminar: *Terminado* (cuenta cómo quedó, puestas y MOE), *Suspendido* (con el motivo) o *Sigue otro día*. Se guarda la hora y el lugar de cada inicio y fin.
- Solo la persona asignada marca el inicio y el fin (la cuenta principal también puede, en lo suyo). Administración no puede "iniciarse": la base lo bloquea.
- **Equipo en ruta** (Agenda → *Equipo*, o Mi empresa): qué está haciendo cada uno ahora, el cronómetro, cuántos terminó, la resolución de cada trabajo, los que quedan sin asignar, el orden de la ruta con flechas y el mapa con la última ubicación de cada uno (si la comparte). Se actualiza sola cada 20 segundos.
- Si alguien sale del equipo, sus trabajos sin terminar quedan *Sin asignar* para dárselos a otro.

### 7. Proveedores y órdenes de compra (Pro y Business)

- **Finanzas → Compras → Proveedores → + Proveedor**. Cada proveedor tiene su lista de precios, que llega de una de estas formas:
  - **Planilla Excel o CSV**: el proveedor te la pasa y la subís (hay una *planilla modelo* para mandarle). TaListo! reconoce solo qué columna es el código, la descripción, el precio, el stock, la unidad y la marca; si algo no coincide lo cambiás antes de cargar.
  - **Link publicado**: por ejemplo una planilla de Google publicada como CSV. Con *Actualizar lista* se trae la versión nueva.
  - **API del proveedor**: el link de la lista (JSON, CSV o Excel), la clave (queda guardada protegida: nadie la vuelve a ver), el link de **stock al momento** con `{codigo}` y el link para **recibir órdenes de compra**.
  - **A mano**: cargás los productos uno por uno.
- En el **presupuesto**, en Materiales tocá **Proveedores**: buscás por nombre, marca o código y el producto se agrega con el costo y tu margen. Si está en dólares te pide la cotización.
- **Compra de materiales** (en el presupuesto): *Revisar stock* compara las cantidades con el stock (en el momento si el proveedor tiene API) y avisa si cambió el precio. *Orden de compra* arma una orden por proveedor, en borrador.
- En la orden: ajustás cantidades, la mandás en **PDF, WhatsApp o email**, o **a su sistema** si tiene API, y le vas cambiando el estado (enviada, confirmada, recibida).
- **Proveedores de TaListo!**: el admin los suma desde /admin (o Compras → + Proveedor → *Proveedor de TaListo!*) y los ven todas las cuentas Pro y Business, sin comisión.
- En una empresa, el permiso nuevo **Compras** maneja proveedores y órdenes (el rol Administración ya lo tiene).
- Para las API con clave y el stock al momento, el servidor necesita `SUPABASE_SERVICE_ROLE_KEY` en Vercel (la misma de Mercado Pago).

### 8. Stock (Business)

- **Finanzas → Stock**. Cada material tiene su **unidad mínima** (unidad, metro, kg, litro…) y sus **presentaciones** (caja x 100, rollo de 100 m, bolsa de 25 kg). Se carga por caja o suelto y el stock se lleva siempre en la unidad mínima, con el desglose a la vista ("2 × Rollo 100 m + 45,5 m").
- **Lugares**: los depósitos de la empresa (local, galpón, camioneta), el stock de **cada persona del equipo** y **cada trabajo** (ticket B2B o trabajo de la agenda).
- Todo se mueve con **comprobantes numerados**: *Ingreso* (compra o stock inicial), *Entrega* (depósito → operario), *A un trabajo*, *Devolución* (de un trabajo, o del operario al depósito), *Devolver al proveedor*, *Conteo* (queda la diferencia con lo que decía el sistema) y *Baja* (rotura, pérdida, vencido, robo).
- Lo que se entrega a otra persona queda **por confirmar** hasta que lo recibe en la app (puede decir que llegó distinto o rechazarlo: lo que no recibe vuelve al origen). Lo mismo cuando un operario devuelve al depósito.
- El operario ve **Mi stock** (desde Mis tickets): confirma lo que le entregan, lo usa en cada ticket con **Materiales** (también al cerrar el trabajo), devuelve lo que sobró y puede pasarle materiales a un compañero. No ve costos. Puede corregir hasta 2 días después de cerrar el trabajo; después, solo quien maneja el stock.
- **Nada se edita ni se borra**: un error se corrige **anulando** el comprobante (quedan el original y su anulación). Cada asiento queda sellado con una huella encadenada a la anterior y la pantalla verifica el stock cada vez que se abre: si alguien tocara la base a mano, lo marca.
- Las **órdenes de compra** se reciben en el stock (*Recibir en el stock*): todo o lo que llegó (queda *Recibida en parte*). Cada producto del proveedor se vincula a un material con cuántas unidades trae, y la próxima vez se reconoce solo. El costo por unidad se actualiza con el precio de la orden.
- Avisos: materiales por debajo del mínimo, personas que salieron del equipo con materiales a su cargo y trabajos cancelados con materiales. Planilla Excel con el stock por lugar.
- En una empresa, el permiso nuevo **Stock y depósito** mueve el stock (Administración ya lo tiene). **Compras** lo ve y recibe las compras. Los costos los ven la cuenta principal, Importes y Compras.

### 9. Trabajo en el lugar, avisos y remitos

- **Mis tickets** separa los clientes **B2B (empresas)** de los **B2C (particulares)**, con su etiqueta y filtro. Tocando un trabajo se abre todo el detalle: qué hay que hacer, dónde (Ir / Waze), llamar o avisarle al cliente por WhatsApp, materiales y **Cotizar**.
- Con el trabajo en curso hay tres botones: **Finalizar** (terminado, o *cancelado* con el detalle: "No hay gente en el sitio"…), **Suspender** (vuelve a coordinación sin asignar, para reagendarlo o pasárselo a otro) y **Multi día** (se elige el día y la hora en la grilla de la semana, viendo lo que ya tiene; después ofrece avisarle al cliente por WhatsApp con un toque).
- **Cotizar**: desde el lugar se anotan materiales y tareas; a Ventas/Administración le llega el aviso y en **Finanzas → Presupuestos** lo pasa a un presupuesto (ya con los renglones) o lo descarta con el motivo. Quien lo pidió recibe la respuesta.
- **Equipo en ruta** muestra arriba los trabajos **Para reagendar** (los suspendidos): día, hora y a quién, y el recordatorio por WhatsApp al cliente.
- **Avisos** (campanita): trabajo asignado (con la dirección), cambio de horario, trabajo terminado, cancelado o suspendido, "quedó libre" cuando alguien termina lo del día, entregas de stock para confirmar y sus respuestas, pedidos de cotización y su respuesta.
- **Notificaciones al celular** (aunque la app esté cerrada): se activan una sola vez. En **/admin → Avisos al celular** tocá *Generar claves*, copiá las dos en Vercel (**Settings → Environment Variables**: `NEXT_PUBLIC_VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY`) y volvé a publicar. Después cada persona toca *Activar* en su celular (en iPhone, primero instalar la app). Sin las claves, los avisos quedan igual en la campanita.
- **Remitos**: cada entrega, material a un trabajo y devolución tiene su **Remito Nº** (numeración propia de la empresa, sin huecos) en PDF con los datos y el logo del negocio, los materiales y lugar para las firmas: **Descargar**, **Imprimir**, **Compartir** (WhatsApp, mail con el PDF adjunto) o **Por mail** con el detalle escrito.

- **Vista para PC** (Pro, Business y admin): barra lateral con las secciones, el equipo y los avisos; agenda semanal en columnas, Equipo en ruta con el mapa al lado y las listas en dos columnas. Se elige en **Perfil → Vista**: *Automática* (PC en pantallas grandes), *PC* o *Celular*. Queda guardada en cada navegador.

### 10. Presupuestos en dólares y comisiones

- Cada presupuesto se cobra en **Pesos**, **Dólares** o **Mixto**. En el mixto cada renglón (y la mano de obra) va en su moneda: se toca el **$** o **US$** del renglón. El cliente ve una columna en dólares y otra en pesos, los dos totales por separado y cuánto equivale todo con la **cotización del dólar** del presupuesto (se recuerda para el próximo). Al pasar de pesos a dólares (o al revés) los precios se convierten con esa cotización.
- En Finanzas los presupuestos en dólares cuentan por su equivalencia en pesos.
- **Comisiones** (Business): en **Finanzas → Comisiones** la cuenta principal y quien tenga el permiso **Comisiones** (viene en el rol nuevo *Gerencia general*) eligen el % de cada vendedor y si es sobre la **venta sin IVA** o la **ganancia**. El vendedor de cada presupuesto es quien lo crea (Gerencia lo puede cambiar). Al marcar el presupuesto como **cobrado** se genera la comisión, en pesos y en dólares según los renglones, y le llega el aviso al vendedor. Se puede editar (% o monto), marcar como pagada o anular. Cada vendedor ve sus comisiones.

### 11. Ruta de los tickets: de la venta al cobro (Business)

- **Relevamiento y presupuesto** marcan si el trabajo **lleva materiales**.
- Al marcar el presupuesto como **Aceptado** se abre **Generar ticket** (también está el botón en la sección *Trabajo* del presupuesto, y se pueden sacar varios tickets del mismo presupuesto). El ticket sale como **B2C**, con su propio **Nº** unido al **Nº del presupuesto**. Si quien lo genera puede agendar, elige día, hora y operario; si no, queda **Por agendar** y le llega el aviso a coordinación (Equipo en ruta → *Por agendar*).
- Tickets **sin presupuesto** (mantenimiento programado, por ejemplo): Agenda → **+** → *Ticket (mantenimiento, sin presupuesto)*.
- Si lleva materiales sale un **pedido de materiales** que tiene que **aprobar Stock** (Finanzas → Stock, arriba). Aprobar abre la entrega ya cargada (al operario, con remito, o directo al trabajo); rechazar pide el motivo y les avisa a quien lo pidió y al operario. El operario ve los materiales y el estado del pedido en su ticket.
- Cuando el operario cierra el trabajo le llega el aviso de **falta cobrar** a quien maneja los presupuestos; al marcarlo cobrado se genera la comisión.
- **Seguimiento** (Finanzas → Seguimiento): la cuenta principal y quien tenga el permiso **Seguimiento** (viene en *Gerencia general*) ven cada presupuesto con sus tickets por etapa (sin ticket, por agendar, materiales, agendado, en curso, por cobrar, cobrado) y las alertas. Cada presupuesto, ticket y pedido tiene su **Historial** (quién hizo qué y cuándo, también los movimientos de stock) y se puede **corregir** un ticket (reabrir, cancelar o volverlo a por agendar) con el motivo, que queda registrado.

### 12. Facturas y tickets leídos con IA (Pro y Business)

- En **Mis gastos** (botón **Foto**), **Compras** y **Stock** (*Factura con IA*) se le saca una foto a una factura, e-ticket, remito o ticket (o se sube el PDF, hasta 3 páginas). La IA lo lee y se revisa antes de guardar.
- **Gasto** (nafta, peaje, almuerzo…): va a Mis gastos con su categoría. Si está en dólares, se pasa a pesos con la cotización.
- **Compra**: queda el **proveedor** (si ya existe, se reconoce por el RUT o el nombre) con el **precio unitario de cada artículo**, que después aparece al buscar materiales en los presupuestos. En Business, con el permiso Stock, los materiales tildados **entran al stock** con un comprobante de ingreso y su costo; los que no estaban se crean. Se puede sumar también a Mis gastos.
- Cada comprobante queda registrado con la foto, quién lo cargó y qué se generó. Si se intenta cargar dos veces el mismo (mismo número y proveedor), avisa.
- **Activarlo (Google Gemini, tiene uso gratis)**: creá una clave en [aistudio.google.com](https://aistudio.google.com) (Get API key) y cargala en Vercel → Settings → Environment Variables como `GEMINI_API_KEY`; después volvé a publicar. Usa `gemini-3.8-flash` (se cambia con `GEMINI_MODEL`). Ojo: en el uso gratis Google puede usar las fotos y lo leído para mejorar sus productos (y revisarlo personas) y hay un cupo diario por proyecto, compartido por todas las cuentas de TaListo!. Si algún día activás la facturación en AI Studio (misma clave, sin cambiar nada acá), los datos dejan de usarse y el cupo sube, pero pasa a cobrar por uso.
- Para que siga siendo gratis: no actives la facturación en ese proyecto de Google. Cuando se termina el cupo del día la app avisa y no cobra nada.
- **Tope por mes**: lo fijás en /admin (por defecto 60 lecturas en Pro y 300 en Business por cuenta). Las que fallan no cuentan.
- **Si Google tarda**: arranca con Gemini 3.8 Flash. Si a los 25 segundos no contestó, suma Gemini 3.5 Flash-Lite sin cortar al primero; después 3.6 Flash y 3.1 Flash-Lite. Gana el primero que responda bien, y se espera hasta casi 3 minutos. Si un modelo falla enseguida, el siguiente entra al momento. `GEMINI_MODEL` cambia el primero de la lista.

### 13. Órdenes de trabajo con IA (Pro y Business)

- En **Trabajos B2B** (*Cargar orden de trabajo con IA*) o en la **Agenda** (**+** → *Orden de trabajo con IA*): se le saca una foto a la orden, se sube el PDF (hasta 3 fotos o archivos) o se pega el texto del mail.
- La IA arma un ticket por cada trabajo, aunque vengan varios en el mismo mail: fecha, hora, dirección, cliente, código de cliente, código Bykom, nº de orden o ticket y la tarea. Si reconoce la empresa la elige sola.
- **No inventa códigos**: lo que no figura queda vacío, el ticket se carga igual y se completa a mano después. El código Bykom se guarda tal cual, con letras, guiones y barras. Si la orden es solo texto, un código que no aparece en ese texto se descarta.
- Se revisa antes de cargar: lo que falta se marca (la fecha nunca se inventa) y lo que ya estaba cargado (mismo nº de orden y empresa) queda sin tildar.
- Al tocar **Cargar**, cada ticket queda **pendiente en la agenda**, con la tarifa de la empresa, y entra en la planilla cuando se finaliza. En Business se asigna a alguien del equipo desde la misma revisión.
- La dirección se ubica sola en el mapa solo si se encuentra la puerta exacta. Si no, queda sin punto (Ir y Waze buscan la dirección escrita) y se marca desde el ticket.
- Lo hace quien tiene el permiso de agendar tickets. Comparte el **tope por mes** con los comprobantes y las lecturas que fallan no cuentan. De cada lectura se guarda quién y cuándo; los datos quedan solo en los tickets cargados.
- Usa la misma clave `GEMINI_API_KEY`. Ojo: en el uso gratis Google pide no mandar datos personales o confidenciales, y las órdenes traen nombre, dirección y teléfono de los clientes finales. Para usarla con órdenes reales conviene activar la facturación en AI Studio (misma clave, sin cambiar nada acá): así Google no usa esos datos para mejorar sus productos.

### Correo de órdenes con IA (SQL 32, se contrata aparte)

- Cada cuenta tiene su dirección, por ejemplo `instaluy@ordenes.taok.uy` (se elige en **Trabajos B2B → Correo de órdenes**, `/panel/correo`). Los clientes B2B mandan ahí la orden (PDF, foto o el texto del mail) o la reenvía la propia cuenta, y la IA la carga sola como **ticket pendiente**, con la tarifa del cliente. Llega un aviso a quienes agendan tickets.
- **De qué cliente B2B es**: por quién la manda (el email del cliente o los remitentes que se cargan en esa pantalla, una dirección o un dominio entero como `@gamma.com.uy`); si no, por el nombre que lee la IA; si no, el cliente por defecto (o el único). Con *Solo remitentes conocidos* lo demás queda rechazado.
- Igual que la carga con IA a mano: **no inventa códigos**, la dirección se ubica en el mapa solo si se encuentra la puerta, un mail nunca se carga dos veces y un ticket con el mismo nº del mismo cliente no se repite. Si la orden no trae fecha queda para el día que llegó, con una nota.
- **Se cobra aparte** en cualquier plan (Free, Pro o Business): suscripción propia de Mercado Pago (`external_reference` `correo:<cuenta>`), la contrata la cuenta principal. Precio y tope de mails por mes en `/admin` → Planes Pro y Business (por defecto UYU 290 y 300 mails). El admin lo regala desde `/admin/correo`.
- **Cómo llega el mail**: el subdominio `ordenes.taok.uy` apunta (MX) a **Resend** (recepción de mails, gratis hasta 3.000 por mes). En Resend, el dominio `ordenes.taok.uy` con *Receiving* y un webhook a `https://www.taok.uy/api/correo/entrante` con el evento `email.received`. En Vercel: `RESEND_API_KEY` y `RESEND_WEBHOOK_SECRET` (el *Signing secret* del webhook). Las direcciones no son buzones: no tienen costo por cuenta.
- El mail se anota enseguida (si la base falla, Resend lo reintenta) y la lectura con IA sigue después de contestar. Usa la misma `GEMINI_API_KEY`.

### Listas de precios en PDF con IA (Pro y Business)

- En la ficha del proveedor, **Lista de precios** → *Leer PDF o fotos con IA*. Hasta 80 páginas o 30 fotos.
- La app parte el PDF en **tandas de 2 páginas** y lee 2 tandas a la vez. Si una tanda no sale completa o tarda demasiado, la vuelve a leer de a una página; si falla igual, se reintenta solo esa. Las que ya se leyeron no se repiten.
- Se revisa antes de cargar: cantidad de productos, una muestra, avisos de la IA y si la moneda o el IVA de la lista no coinciden con el proveedor. Los repetidos (mismo código, o misma descripción sin código) quedan una vez.
- Por defecto **solo suma productos y actualiza precios**. Si se marca *Es la lista completa* (solo cuando se leyeron todas las páginas), lo que no está en la lista deja de aparecer, igual que con el Excel.
- **Toda la lista cuenta como 1 lectura** del tope del mes, y solo si se pudo leer alguna tanda (SQL 18).
- Lo puede hacer quien edita el proveedor (en una empresa, el permiso de compras).

### 14. Cierre de planillas por cliente B2B

- En **Trabajos B2B**, botón **Cierre** (o en la ficha del cliente): cada empresa cierra el día que quiera. Si cierra el 25, la planilla de noviembre va del 26/10 al 25/11 y el 26 abre sola la de diciembre. Sin configurar sigue siendo el mes calendario.
- **Un mes que cierra distinto**: se cambia la fecha solo de esa planilla y la siguiente abre al otro día. Ningún día queda afuera ni entra en dos planillas.
- **Lo ya liquidado no se mueve**: el día de cierre nuevo rige desde la planilla que se está viendo; las anteriores quedan con sus fechas. Si la anterior todavía no se liquidó y tiene que cerrar antes, se cambia la fecha de esa planilla.
- Cada planilla se llama como el mes en que cierra; el Excel lleva el período en el subtítulo. Entran los trabajos finalizados con fecha dentro del período.
- **Finanzas** sigue mostrando los resultados por mes calendario, según la fecha de cada trabajo.

### 15. Inteligencia de compras (Business)

- **Historial de precios**: cada compra registrada (comprobante leído con IA o orden de compra recibida) deja el precio de cada artículo con su proveedor, cantidad, costo unitario sin IVA, fecha y el documento que lo respalda (se abre desde la ficha). Lo que ya se había cargado antes del SQL 15 también entra. Los renglones sin precio no se inventan: quedan afuera y se avisa para revisar.
- **Nada se borra**: si un precio estaba mal, se **anula** con el motivo (queda en el historial y en la bitácora). Un documento repetido (mismo proveedor, número, fecha y precio) no duplica precios.
- **Productos equivalentes**: se comparan solo los que son iguales (el mismo material del stock, el mismo producto del proveedor o la misma descripción con sus medidas y la misma unidad). *Cat 5e* no se mezcla con *Cat 6*, ni el rollo con el metro. Si dos son el mismo producto, en la ficha se tocan **Es el mismo** o **Unir con otro artículo** (si la unidad es distinta, pide cuántos trae, por ejemplo 305 m por rollo).
- **Comparador y recomendación**: en **Finanzas → Inteligencia**, en la ficha del proveedor, en la del material del stock y desde el presupuesto: el más económico, la diferencia en $ y %, el último precio, la fecha, la evolución y el stock solo si el proveedor lo informó. La recomendación dice expresamente cuando no hay datos de disponibilidad, confiabilidad, envío o condiciones (las condiciones salen de las *Notas* del proveedor).
- **Alertas** (con los avisos de siempre, a quienes tienen Compras o Stock): aumentos y bajas desde el % que elijas (10 % por defecto, se cambia al final del panel), otro proveedor más barato, sumas que no cierran con el total del comprobante, datos incompletos y precios viejos (sin compras en 90 días, una vez por semana). El flete queda en el historial pero no se compara como un producto.
- **Presupuestos y tickets**: cada renglón muestra el último costo y el mejor precio registrado, con **Usar** para tomarlo y el aviso si es viejo; abajo, cuánto costarían los materiales con los mejores precios y cómo queda la ganancia. Nunca cambia solo un presupuesto: en los aceptados se ve pero no se ofrece cambiar.
- Lo ven la cuenta principal y quienes tienen Compras, Importes, Stock o Seguimiento; ninguna empresa ve los precios de otra. Las cuentas Pro también guardan su historial: si pasan a Business ya lo tienen.
- **Pruebas**: `supabase/pruebas/15_inteligencia_compras_pruebas.sql` crea dos empresas de prueba, compra como lo hace la app y verifica equivalentes, aumentos y bajas, duplicados, historial, aislamiento, presupuestos y datos incompletos. Se corre en el SQL Editor y **no guarda nada**: termina con el mensaje "PRUEBAS OK" (sale como error a propósito para deshacer todo).

### 16. TaListo! Match (etapa 1: visitas técnicas)

- **Cliente** (`/inicio`): pide una visita (rubro, qué pasa, fotos o videos, zona y horario preferido) o elige un profesional de la lista. Los profesionales compatibles (rubro, departamento y barrio) reciben la solicitud y la aceptan o rechazan; el cliente elige uno y un horario libre de su agenda y paga la visita por Mercado Pago. Antes de contratar se le muestran las diferencias entre la visita, el trabajo con garantía (próxima etapa) y contratar por fuera.
- **Profesional** (`/panel/match`): activa Match, elige rubros y zonas, carga la cuenta bancaria, responde solicitudes, ve las visitas (la dirección y el teléfono del cliente aparecen recién con el pago), marca la visita como hecha con su diagnóstico, puede indicar que el cliente siguió por fuera, y ve lo retenido, lo que falta liquidar, lo cobrado, las retenciones y sus calificaciones verificadas. La visita queda también en su agenda. En Business, con el permiso **Match**.
- **Plata**: el cliente paga en la cuenta de Mercado Pago de TaListo!. Se retiene hasta que el cliente confirma la visita (o se confirma sola pasado el plazo, salvo reclamo). Después, desde `/admin/match` → **A liquidar**, hacés la transferencia y la registrás con su referencia. Reparto por defecto: el cliente paga $ 1.500, TaListo! retiene $ 200 al cliente y $ 200 al profesional, y el profesional recibe $ 1.100. El costo de Mercado Pago se reparte (50 % el profesional, 50 % TaListo!, configurable). Ningún pago se marca como hecho sin la confirmación real de Mercado Pago, y un pago repetido no se cuenta dos veces.
- **Devoluciones y reclamos**: las calcula el sistema según las reglas (cancelación con o sin anticipación, penalización al profesional) y quedan pendientes hasta que las aprobás; recién ahí se devuelven por Mercado Pago.
- **Configuración comercial** (`/admin/match`): precio y reparto de la visita (no deja guardar si no cuadra), comisión por trabajo general, por rubro y por cuenta, costo de MP, plazos, cancelaciones, devoluciones, garantía y reclamos, rubros (crear, editar, desactivar, ordenar) e historial de cada cambio con quién, cuándo, antes y después. Solo el admin puede cambiarla (lo controla la base) y nunca toca operaciones ya hechas.
- **Actividad**: se registra solo qué hizo cada usuario (por ejemplo, "publicó una solicitud" o "abrió Stock"), nunca contenido, para las estadísticas de la etapa 3.
- **Pruebas**: `supabase/pruebas/19_match_pruebas.sql` (12 grupos: configuración solo del admin, compatibles, reserva sin doble cobro, pago idempotente, reparto de los $ 1.500, confirmación automática, cancelaciones y devoluciones, pagos tardíos, contratación por fuera, liquidación, aislamiento y actividad). No guarda nada.
- **El primero disponible** (SQL 20): el cliente puede no elegir profesional. Paga la visita al publicar, elige "hoy, lo antes posible" o un día y franja (mañana o tarde), y el pedido aparece en **Mapa → Pedidos** y en **Match → Para tomar** de los técnicos **Pro y Business** con Match activo, ese rubro y la cuenta bancaria cargada (de cualquier zona; a los del departamento les llega un aviso). En el mapa se ve la zona aproximada (~1 km), el pedido y las fotos; la dirección y el teléfono, recién al tomarlo. El primero que lo toma elige a qué hora llega (dentro de lo pedido) y la visita entra a su agenda (en Business, asignada a quien la tomó). Mismo precio y reparto que la visita. Si nadie lo toma a tiempo (pedidos para hoy: 4 horas, configurable; otro día: 1 hora antes de que termine la franja) o el cliente lo cancela antes, queda la devolución total para aprobar. Los Free ven la invitación a pasar a Pro. Se activa o desactiva en `/admin/match` → Configuración.
- **Pruebas de "el primero disponible"**: `supabase/pruebas/20_match_primero_pruebas.sql` (10 grupos: se paga antes de publicar, quién lo ve en el mapa y qué ve, el primero gana, hora de llegada, Business, cancelación, vencimiento, pagos tardíos, liquidación igual y solo el admin lo activa). No guarda nada.
- **Urgencias y fuera de horario** (SQL 21): la visita tiene dos tarifas, las dos editables en `/admin/match` → Configuración: normal ($ 1.500 = 200 + 200 + 1.100) y urgencia ($ 2.500 = 300 + 300 + 1.900). Se cobra urgencia si el cliente marca "Es urgente" o si la visita empieza fuera del **horario normal** (por defecto lunes a viernes de 8 a 18 y sábados de 8 a 13; se edita día por día). Fuera de horario solo van los profesionales que activan "Atiendo urgencias y fuera de horario" en su perfil Match: a ellos se les ofrecen también horarios fuera de su horario de trabajo, dentro de la franja de urgencias (por defecto de 7 a 23). En "el primero disponible" el precio se decide al publicar (urgencia si está marcado o si no queda horario normal en lo pedido, con una hora de margen); si se cobró normal, el técnico llega en horario normal. Las operaciones ya creadas mantienen su importe. Se puede apagar con "Cobrar la tarifa de urgencia".
- **Pruebas de urgencias**: `supabase/pruebas/21_match_urgencias_pruebas.sql` (9 grupos: configuración del admin, qué es horario normal, horarios y precios que ve el cliente, tarifa al reservar, "es urgente", precio de "el primero disponible", quién lo ve y a qué hora llega, urgencias apagadas y que lo ya creado no cambia). Usa días fijos de la semana siguiente, así que da lo mismo cuándo se corra. No guarda nada.
- **Nuevo cobro** (SQL 23): el cliente paga el precio del técnico + la tarifa de TaListo! ($ 500). Por defecto la visita es $ 1.000 + 500 = $ 1.500 y la urgencia $ 2.000 + 500 = $ 2.500; el técnico recibe el 100 % de su precio y la comisión de Mercado Pago la paga TaListo!. Se cambia en `/admin/match` → Configuración.
- **Cotizar la visita**: al aceptar una solicitud el profesional puede poner su precio (el cliente ve su precio + la tarifa de TaListo!). En los pedidos de WhatsApp, desde *Para tomar* puede **Tomar** a precio base o **Cotizar** (precio y hora de llegada); el cliente elige por WhatsApp. Mínimo y máximo de cotización en `/admin/whatsapp` → Configuración.
- **Cobro del profesional**: cuenta bancaria o **giro por Abitab** (a la cédula del titular), en Match → Mi Match. El admin lo ve al liquidar.
- **Pedidos por WhatsApp** (`/admin/whatsapp`): el bot reconoce el rubro, hace las preguntas con opciones de ese rubro (se editan en *Preguntas por rubro*), pide detalle, fotos, dirección o ubicación y cuándo, y publica el pedido como "el primero disponible". El cliente paga recién cuando un técnico lo toma o cuando acepta una cotización (le llega el link de Mercado Pago por WhatsApp; si no paga en 30 minutos, el pedido vuelve al mapa). Al final le pregunta si quedó bien: con el visto bueno se libera el pago al técnico; si tuvo un problema, queda el reclamo. *Probar el bot* lo simula sin WhatsApp; en *Conversaciones* se ven las charlas y se puede responder a mano (el bot se pausa). Si alguien escribe *AYUDA*, se avisa al admin.
- **Conectar WhatsApp con YCloud** (coexistencia, SQL 33): el número sigue en la app WhatsApp Business del celular y además lo atiende el asistente. En YCloud (plan Free) se conecta el número con *WhatsApp Business App Coexistence* y se agrega el webhook `https://www.taok.uy/api/whatsapp/ycloud` (eventos `whatsapp.inbound_message.received` y `whatsapp.smb.message.echoes`). En Vercel: `YCLOUD_API_KEY`, `YCLOUD_WEBHOOK_SECRET`, `WHATSAPP_NUMERO` (+598…) y `WHATSAPP_PLANTILLA`. Cuando se contesta desde el celular o desde el admin, el asistente se calla en esa charla y vuelve si pasan las horas configuradas (24 por defecto) sin respuesta. La app del celular hay que abrirla al menos cada 13 días.
- **O directo con Meta** ("Cloud API", el número no puede estar en la app del celular): en Vercel cargás `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_APP_SECRET` y `WHATSAPP_VERIFY_TOKEN`; en Meta, el webhook `https://www.talisto.lat/api/whatsapp` (campo *messages*) y la plantilla `talisto_aviso` (Utilidad, español: *Novedades de tu pedido en TaListo!: {{1}}*) para avisar después de 24 horas. Los pasos están en `/admin/whatsapp` → Configuración. Desde octubre de 2026 Meta cobra cada mensaje (en Uruguay, unos US$ 0,011).
- **Pruebas**: `supabase/pruebas/23_whatsapp_cotizaciones_pruebas.sql` (8 grupos: nuevo cobro, cotización al aceptar, pedido por WhatsApp, tomar y pagar, pago vencido, cotizaciones, Abitab, avisos y permisos). No guarda nada.
- **Cotizar también en la app** (SQL 24): "el primero disponible" desde la app funciona igual que WhatsApp: se publica gratis y el cliente paga cuando un técnico lo toma a precio base o cuando acepta una cotización (si la visita sale más cara: el técnico pone su precio y hora de llegada, y el cliente ve precio + $ 500 de TaListo!). Las cotizaciones aparecen en el pedido del cliente con *Aceptar y pagar*, y le llegan los avisos en la app. Si nadie lo toma, vence sin cobrar nada. La columna `primero_cobro_adelantado` de la configuración vuelve al cobro al publicar (queda apagada).
- **Materiales reservados en el ticket** (SQL 25): Stock asigna los materiales a un ticket (de la agenda o B2B) y salen del depósito: quedan reservados para ese trabajo. Al asignar ya aparece lo previsto en el ticket o el presupuesto, y al aprobar un pedido de materiales van directo al ticket. Quien hace el trabajo los **procesa ítem por ítem** (todo o una parte; "Procesar todo" para lo completo): lo procesado figura como **INSTALADO** y sale del stock. Lo que no se procesa queda **pendiente de devolución** cuando el trabajo termina o se cancela (aviso en Stock y lista en *Lugares*); con **Gestionar la devolución** vuelve todo al depósito y el ticket queda en 0. El técnico también puede devolverlo a su stock. Un procesado se puede anular (vuelve al ticket). Lo que había quedado en trabajos ya terminados se pasó una sola vez como instalado.
- **Calificación de 0 a 10** (SQL 26): al dar el **visto bueno** el cliente califica de 0 (malo) a 10 (excelente) la **puntualidad**, la **velocidad** y el **desempeño**; la nota de esa contratación es el promedio de las 3. El puntaje del profesional es el **promedio de sus últimas 10 contrataciones** calificadas (en la 11ª cuenta de la 2ª a la 11ª, y así), para que un mal día se supere rápido. Se muestra en estrellas: **promedio ÷ 2, con fracción** (7 → 3,5 ★), mínimo 1 ★. El perfil público y el panel del técnico muestran el promedio, las estrellas y la barra de cada punto; cada reseña muestra su nota y sus 3 puntos. Por WhatsApp el bot hace las 3 preguntas y el visto bueno se da al terminar. Las calificaciones viejas (1 a 5 ★) se pasaron a 0–10 (× 2) y cuentan hasta que las nuevas las reemplacen. **Orden para los clientes**: primero los de más **puntaje sostenido** = promedio de su puntaje día a día en los últimos 6 meses (antes de la primera calificación cuenta 2,5 ★); así 4,5 ★ hace 6 meses queda arriba de 5 ★ hace un mes. Se usa en la lista de técnicos y para elegir a quién se invita; el técnico lo ve en su panel (Calificaciones).
- **Pruebas**: `supabase/pruebas/26_calificaciones_pruebas.sql` (6 grupos: de nota a estrellas, visto bueno con la calificación, promedio de las últimas 10, cómo se ve en el perfil y el panel, la forma de antes y WhatsApp, y orden por puntaje sostenido). No guarda nada.
- **Pruebas**: `supabase/pruebas/25_stock_tickets_pruebas.sql` (6 grupos: asignar al ticket, procesar ítem por ítem, pendiente de devolución, devolver todo y quedar en 0, anular un procesado y devolución del técnico). No guarda nada.
- **Pruebas**: `supabase/pruebas/24_cotizar_app_pruebas.sql` (6 grupos: se publica sin pagar, cotiza y el cliente la ve, acepta y paga con liberación al técnico, tomar a precio base, vencimiento sin cobro y cobro adelantado). No guarda nada.
- **Match en automático** (SQL 27): cada minuto, dentro de Supabase (`pg_cron`), vence los pagos no hechos, los pedidos que nadie tomó y confirma las visitas sin respuesta, y llama a `/api/match/cron` para mandar los avisos al celular y por WhatsApp (necesita `SUPABASE_SERVICE_ROLE_KEY` en Vercel; sin ella responde 503 y no pasa nada). La app reconoce ese llamado con la llave de la tabla `cron_llaves`, que nadie más puede leer. El cliente tiene **20 minutos** para pagar. Al pedir un técnico (app y WhatsApp) solo aparecen los rubros con técnicos disponibles; los demás siguen activos para que los técnicos los elijan en su perfil.
- **Pruebas**: `supabase/pruebas/27_match_automatico_pruebas.sql` (3 grupos: plazo de pago, llave de la tarea y rubros con técnicos). No guarda nada.
- **Páginas legales** (SQL 28): `/terminos` y `/privacidad` (Ley 18.331 y URCDP), enlazadas en la portada y aceptadas al crear la cuenta. El **responsable** (razón social) y el **correo de contacto** se cargan en `/admin` → Configuración; mientras estén vacíos dicen "TaListo!" y "el correo de contacto de TaListo!". Conviene que las revise un abogado.
- **Sumate como técnico** (`/sumate`): página para invitar técnicos por WhatsApp o redes, con lo que cobran (sale de la configuración) y los pasos para empezar.
- **Mails de la cuenta** (`supabase/mails`): confirmar cuenta, recuperar clave, cambiar correo y link de acceso, en español y con los colores de TaListo!. Se pegan en Supabase → Authentication → Email Templates; Supabase deja editarlos recién con un correo propio (SMTP). Los pasos están en `supabase/mails/LEEME.md`.
- **Países y localidades** (SQL 29): 20 países de Latinoamérica con sus departamentos, provincias, estados o regiones y unas 23.000 localidades y barrios (base pública countries-states-cities-database, licencia ODbL). Al crear la cuenta se elige país, región y localidad; si la localidad no está se escribe y queda **en revisión** hasta que el admin la apruebe, la una con otra o la rechace (`/admin/paises`). Cada cuenta puede cambiar su ubicación desde Inicio o Mi perfil. Cada país tiene su moneda, cómo se llaman sus regiones y localidades, y sus precios en moneda local (visita, urgencia y planes). Solo **Uruguay** está activo: para abrir otro país hace falta su cuenta de Mercado Pago local y que Match cobre en su moneda. En *Cuentas por zona* se ve cuántos clientes y técnicos hay en cada región, para planificar técnicos, proveedores y publicidad local.
- **Pruebas**: `supabase/pruebas/29_paises_localidades_pruebas.sql` (6 grupos: datos cargados, lugar al crear la cuenta, mi ubicación, localidades propuestas, países y cuentas por zona). No guarda nada.
- **Trabajos de varios días** (SQL 30): al cerrar un día como *Multi día* queda en la agenda, ese día, un registro de lo trabajado (horario y avance) con la leyenda *Multi día · Sigue el …*, *Se continuó el …* o *Terminado el …*. Si todavía no se puede coordinar cuándo se sigue, se marca *Todavía no se puede coordinar*: el registro dice *Pendiente de coordinar continuación* y el trabajo aparece arriba de la agenda con **Elegir día**. Si se vuelve a empezar sin coordinar, deja de estar pendiente solo.
- **Pruebas**: `supabase/pruebas/30_multidia_agenda_pruebas.sql` (4 grupos). No guarda nada.
- **Producción del equipo** (`/panel/equipo/produccion`): por período, los tiempos de cada servicio (del cronómetro Iniciar / Finalizar) y la comparativa entre las personas: trabajos, horas, promedio por trabajo, puestas equivalentes, puestas por hora, suspendidos e importe (solo con Importes). Se baja en Excel.
- **Roles sin importes** (SQL 31): los precios e importes de los trabajos los ve y los pone solo la cuenta principal o quien tiene **Importes**. El rol **Encargado** (agenda, agendar tickets y trabajar) crea y edita tickets con puestas, MOE y materiales; la base pone el precio del cliente y conserva los precios que ya había. *Agendar tickets* ya no da acceso a Finanzas. En el editor de roles hay plantillas (Encargado, Operario, Administración, Ventas) para partir de una.
- **Pruebas**: `supabase/pruebas/31_roles_sin_importes_pruebas.sql` (6 grupos). No guarda nada.
- **Registro de cada día desde el ticket** (SQL 34): si un ticket B2B pasa a otro día desde su formulario (*Sigue otro día*), la base deja en la agenda el registro del día trabajado, con el horario del cronómetro y lo que se hizo, igual que al cerrar desde *Mis tickets*. También se puede dejar *pendiente de coordinar*. Al correrlo recupera los días que se habían trabajado y no quedaron registrados.
- **Pruebas**: `supabase/pruebas/34_jornadas_desde_el_ticket_pruebas.sql` (4 grupos). No guarda nada.
- **Recomendar para cotizar al cerrar** (SQL 35): al cerrar un trabajo (técnico en *Mis tickets*, o en el formulario del ticket) se puede dejar qué conviene cotizar a futuro, por ejemplo "una fuente de 12V 8A nueva". Le llega como aviso (campanita y push) al **vendedor del cliente**, con lo que hizo el técnico, y queda en Presupuestos → *Pedidos de cotización* para armar el presupuesto. El vendedor se elige en la ficha del cliente; sin vendedor, les llega a todos los que tienen Presupuestos.
- **Pruebas**: `supabase/pruebas/35_cotizar_al_cerrar_pruebas.sql` (4 grupos). No guarda nada.
- **Próximas etapas**: 2) trabajo con garantía (presupuesto en TaListo!, pago, comisión del 5 %, garantía y reclamos del trabajo); 3) panel de Match con indicadores y dinero, estadísticas de usuarios y actividad (DAU/WAU/MAU, uso por funcionalidad, cronología por usuario) y embudo de conversión.

### Mantenimiento programado (Business · SQL 36)

Correr `supabase/36_mantenimiento_preventivo.sql` en el SQL Editor (después del 35; se puede correr más de una vez).

- **Planillas de control** (Mant. programados → *Planillas*): las arma y las edita solo la **cuenta principal**. Se arranca desde un modelo del rubro (alarmas, cámaras CCTV, piscinas, aire acondicionado, tablero eléctrico, portones, refrigeración, bombas y tanques, mantenimiento general) o en blanco. Cada ítem es un **tilde** (OK / falla / no aplica), un **valor** con unidad y rango (voltaje de salida de las fuentes, pH, cloro, presiones, medidas…), **opciones** (Bajo / Normal / Alto) o **texto**; se marca si es obligatorio y puede llevar una ayuda para el operario. Cada ítem tiene su campo de detalle y la planilla sus observaciones.
- **Ticket de Mantenimiento programado** (Agenda → **+** → *Mantenimiento programado*, o Mant. programados → *Programar* / *Ticket suelto*): la tarea es siempre "Mantenimiento programado" con su planilla. **Una sola vez** o **programado** por cliente y dirección: todos los sábados, cada 2 sábados, varios días de la semana, todos los 15 de cada mes (si el día no existe, el último del mes), cada N meses o cada N días; con hora, duración, operario, desde / hasta y cuántos días antes se crea cada ticket (7 por defecto).
- **Se crean solos**: una tarea diaria en Supabase (pg_cron, 06:05 de Montevideo) y cada vez que coordinación abre la agenda. Al operario le llega el aviso. Si a esa hora la persona ya tiene otro trabajo, el ticket queda **Por agendar** con el motivo, para que coordinación lo acomode. Al editar o pausar una programación, los tickets futuros que nadie empezó se rehacen (o se sacan); los hechos quedan con su planilla.
- **El operario** ve la planilla en *Mis tickets* (chip *Planilla 3/10*, botón en el ticket y en el cierre), tilda, carga los valores y el detalle, y puede guardar a medias. **No puede finalizar** el ticket si faltan ítems obligatorios (lo controla la base). Los valores fuera de rango y las fallas quedan como **alertas**.
- **Coordinación** (cuenta principal, Agenda o Agendar tickets) ve en Mant. programados → *Resultados* lo hecho en los últimos 3 meses y lo de los próximos 14 días, con el avance y las alertas, y puede corregir una planilla aunque el ticket esté cerrado. En el formulario del turno se le puede poner o cambiar la planilla a cualquier trabajo mientras no tenga valores cargados.
- **Pruebas**: `supabase/pruebas/36_mantenimiento_preventivo_pruebas.sql` (8 grupos: planillas, programación semanal, planilla del operario, fechas, editar, tarea diaria, ticket suelto y aislamiento). No guarda nada.

### Informe, fotos, firma e historial del mantenimiento programado (SQL 37)

Correr `supabase/37_preventivo_informe.sql` (después del 36; se puede correr más de una vez). Crea el bucket privado `preventivos` en Storage.

- **Fotos de evidencia** en la planilla: generales (antes / después, el equipo funcionando) o de un control puntual (botón *Foto* de cada ítem), con nota. Se achican antes de subir y quedan privadas (`preventivos/<cuenta>/<ticket>/…`): las ve el equipo que tiene acceso al ticket. Hasta 40 por ticket.
- **Materiales y productos usados** con cantidad y unidad (cloro, batería, cable…), además de lo que salió del stock para ese trabajo.
- **Firma del cliente** con el dedo, con aclaración y documento opcional. **Sin firma no se cierra el ticket** (lo controla la base): si no había nadie, se marca *No hay quien firme* y el motivo queda escrito en el informe.
- **Informe PDF para el cliente** (botón *Informe* en la planilla, en Resultados y en la ficha del cliente; al cerrar el ticket se ofrece mandarlo): datos de la empresa con logo, cliente y visita, cada control con su resultado, rango y estado (alertas en rojo), materiales, detalle técnico, fotos y la firma. Se manda por WhatsApp o mail desde el celular, o se baja. Si el ticket sigue abierto sale como BORRADOR.
- **Historial por cliente**: en la ficha del cliente, sección *Mantenimientos* con cada visita, alertas, fotos, firma y su PDF.
- **Excel con valores y gráficos** (ficha del cliente o Mant. programados → *Resultados*, por período): hoja *Resumen*, hoja *Gráficos* con la evolución de cada valor medido y el rango correcto como línea punteada, una hoja por cliente y planilla con todos los valores (fuera de rango en rojo) y la hoja *Materiales* con los totales.
- **Pruebas**: `supabase/pruebas/37_preventivo_informe_pruebas.sql` (4 grupos: fotos, materiales, firma e informe / historial). No guarda nada.

### Equipos con número, link del cliente y etiquetas QR (SQL 38)

**Orden:** primero subí el código (git push → Vercel publica solo) y recién después corré `supabase/38_equipos.sql` en el SQL Editor (después del 37; se puede correr más de una vez). Así nadie ve planillas vacías en el medio. Antes de tocar nada guarda una copia de las planillas en `_respaldo_registros_38`.

- **Equipos**: cada cosa que se mantiene (un sistema de cámaras, una piscina, cada aire…) es un equipo con su código: `CCTV-001`, `PIS-003`, `AA-012`. El prefijo sale del tipo de equipo (Mant. programados → *Equipos*; la cuenta principal cambia prefijos y la planilla por defecto de cada tipo). Se cargan desde la ficha del cliente (*Equipos* → *+ Equipo*), con dirección, ubicación, marca, modelo, serie y otros datos.
- **Una visita, varios equipos**: al programar (o en un ticket suelto) se eligen los equipos; cada uno lleva su planilla (la suya, la de la programación o la de su tipo). El operario los recorre uno por uno; la firma, los materiales y las fotos generales son de la visita. Coordinación puede cambiar los equipos de un ticket abierto desde la planilla.
- **Historial por equipo**: en la ficha del cliente, cada equipo con su último y próximo mantenimiento, los gráficos de los valores medidos y el informe PDF de ese equipo. El informe de la visita trae una sección por equipo. El Excel saca una hoja por equipo.
- **Link del cliente** (`/c/…`, ficha del cliente → *Link*): el cliente ve sus equipos, el historial, los gráficos y baja los PDF, sin cuenta. Solo ve lo finalizado. Se puede hacer uno nuevo (el anterior deja de andar) o apagarlo. Necesita `SUPABASE_SERVICE_ROLE_KEY` en Vercel (ya está para Mercado Pago).
- **Fotos en el link del cliente**: cada visita tiene *Ver fotos* (las del equipo y las generales de la visita), que se agrandan al tocarlas. También salen los mantenimientos sin equipo cargado, en *Otros mantenimientos*. Las fotos quedan guardadas mientras no se borren de la planilla (el link muestra los últimos 3 años); las nuevas se guardan en 1280 px, que alcanza como evidencia y ocupa menos. No necesita SQL.
- **Etiquetas QR** (ficha del cliente → *QR*): para pegar en cada equipo. El técnico la escanea y abre el equipo o el ticket del día; el cliente con su link ve el historial; cualquier otro ve solo el código y quién lo mantiene.
- Lo que ya estaba cargado pasa solo: un equipo por cada cliente, dirección y planilla, y cada ticket queda con su equipo.
- **Más adelante**: el link del cliente ya tiene lugar para invitarlo a pedir otros servicios en la app (`MOSTRAR_OTROS_SERVICIOS` en `lib/portal.js`, hoy apagado).
- **Pruebas**: `supabase/pruebas/38_equipos_pruebas.sql` (7 grupos: tipos y códigos, programación con equipos, planilla por equipo y cierre, historial e informe, link del cliente y QR, aislamiento, borrar). No guarda nada.

### Informe automático al cerrar el ticket (SQL 43)

**Orden:** primero publicar el código y después correr `supabase/43_informe_automatico.sql`. Arranca apagado: cada empresa lo prende en Mant. programados → *Informes* (cuenta principal o permiso *Equipo*). Pruebas: `supabase/pruebas/43_informe_automatico_pruebas.sql`.

- Al finalizar un mantenimiento con planilla, el servidor arma el PDF y lo manda al **cliente** y a la **empresa** (cuenta principal, los roles elegidos y otros mails). El operario no manda nada.
- **Mail**: con el de TaOK! (Resend, desde `informes@ordenes.taok.uy`, a nombre de la empresa y con las respuestas a su mail; se cambia con `CORREO_INFORMES`) o con la casilla de la empresa (SMTP: Gmail con contraseña de aplicación, Zoho o la del dominio). Outlook y Hotmail no permiten SMTP con contraseña.
- **WhatsApp**: con el número propio de la empresa en YCloud y una plantilla de Utilidad aprobada con encabezado de documento. Es aparte del WhatsApp de TaOK! y de su interruptor.
- **Cola** (`informe_envios`): `pg_cron` llama cada minuto a `/api/informes/enviar` si hay algo pendiente. Si falla, reintenta (2 min, 10 min, 1 h, 6 h) y después avisa. En la planilla del ticket cerrado, coordinación ve a quién le llegó y puede **Reenviar**. Reabrir y cerrar no lo manda dos veces.
- Las contraseñas se guardan cifradas con una llave que sale de `SUPABASE_SERVICE_ROLE_KEY`: si se cambia esa clave, cada empresa las tiene que volver a cargar.

### Contacto de los clientes (SQL 44)

Correr `supabase/44_contacto_clientes.sql` (después del 43). Producción, y cualquier rol que solo tiene *Trabajar en tickets*, no recibe el teléfono ni el mail de los clientes (lo controla la base) y no ve *Llamar*, *Avisar* ni el informe para mandar. Los ven la cuenta principal, Encargado, Administración, Gerencia y Ventas. Pruebas: `supabase/pruebas/44_contacto_clientes_pruebas.sql`.

### "Mantenimiento programado" (SQL 39)

Lo que antes se llamaba *mantenimiento preventivo* pasa a llamarse **Mantenimiento programado**. Correr `supabase/39_mantenimiento_programado.sql` (después del 38; se puede correr más de una vez): cambia el nombre por defecto de las programaciones, pasa al nombre nuevo las programaciones y los tickets que tenían el nombre de antes (los que tienen un título propio no se tocan) y actualiza avisos y mensajes. En el código, las tablas, funciones y la ruta `/panel/preventivos` conservan el nombre "preventivo".

> La rama `mantenimiento-programado` (con un `38_mantenimiento_programado.sql`) quedó reemplazada por este SQL 39: no correr ese archivo, porque pisa las funciones de equipos.

### Arreglos de la auditoría de seguridad (SQL 40)

Primero se publica el código y después se corre `supabase/40_seguridad.sql` (se puede correr más de una vez). Pruebas: `supabase/pruebas/40_seguridad_pruebas.sql` (no guarda nada).

- **Envíos de WhatsApp y tarea de Match:** `/api/whatsapp/avisar` y `/api/match/cron` solo atienden a la base (con su llave de `cron_llaves`) o al cron de Vercel (con `CRON_SECRET`, cargada en Vercel). Cada mensaje de la cola queda reservado 5 minutos al tomarlo, así nunca sale dos veces.
- **Perfiles profesionales y horarios:** sin cuenta no se leen. Con cuenta, cada uno ve el suyo y el de las empresas en las que trabaja. Los perfiles de Match se ven con las funciones públicas de siempre, sin teléfono.
- **Configuración:** la tabla entera la ve solo el administrador. Las pantallas usan `config_publica()` (`lib/configPublica.js`): precios y textos públicos para todos, y las condiciones de Match para los profesionales.
- **Avisos al celular:** los datos de los celulares los lee solo el servidor (`avisos_para_push_de`, con la clave de servicio). Cada uno borra solo sus suscripciones.
- **pg_net:** se les quita a `anon` y `authenticated` el permiso de llamar a otras webs desde la base.

### 17. Seguridad

- La base controla todo (no la pantalla): cada cuenta solo ve y cambia lo suyo o lo que su rol permite, nadie puede pasar datos de una cuenta a otra, sin sesión solo se ve lo público, y las funciones internas no se pueden llamar desde afuera.
- La app manda encabezados de seguridad (no se puede meter dentro de otra página, solo carga scripts propios, conexiones solo a Supabase y los mapas).
- El permiso **Equipo** de un rol permite invitar y cambiar roles: dáselo solo a gente de confianza.
- Las claves (`SUPABASE_SERVICE_ROLE_KEY`, `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `VAPID_PRIVATE_KEY`) van solo en Vercel; nunca en el código ni en mensajes.
- Las comisiones solo se cambian con las funciones de la base: el % y los pagos los manejan la cuenta principal y el permiso Comisiones; cada vendedor solo ve las suyas.
- Los avisos los arma la base (cada uno le llega solo a quien corresponde) y el servidor solo los entrega a los servicios de notificaciones de Google, Apple, Mozilla y Microsoft, cifrados de punta a punta.
- Los links de los proveedores solo se consultan desde el servidor, con https, nunca a direcciones internas y con tiempo y tamaño máximos. Las claves de sus API quedan en una tabla que la app no puede leer.
- El historial de precios solo lo escribe la base (al registrar una compra o recibir una orden): desde la app se lee y, con permiso, se anula con motivo; no se puede editar ni borrar.
- El stock solo se mueve con las funciones de la base, de a una operación por empresa, y nunca queda en negativo. Los comprobantes y asientos no se pueden modificar ni borrar desde la app (solo se borran si se borra la cuenta entera).

## Trabajar desde tu PC (Windows)

Necesitás [Git](https://git-scm.com/download/win) y Node 20.9 o más nuevo. Conviene una carpeta fuera de OneDrive
(por ejemplo `C:\proyectos`), para que OneDrive no sincronice `node_modules`.

**Primera vez**

```bash
cd C:\proyectos
git clone https://github.com/santiagoguerramunoz/talisto.git
cd talisto
npm install
npx vercel login
npx vercel link              # elegí el equipo gstudiosoft1 y el proyecto talisto
npx vercel env pull .env.local
npm run dev                  # http://localhost:3000
```

**Cada vez que trabajes**

```bash
git pull                     # trae los cambios que hizo Claude
npm install                  # solo si cambió package.json
npm run dev
```

**Guardar y publicar**

```bash
git add .
git commit -m "qué cambiaste"
git push                     # guarda el código en GitHub
npx vercel --prod            # publica en https://www.talisto.lat
```

## Archivos

```
supabase/01 … 36                → base de datos (correr en orden en Supabase; el 29 tiene 3 partes de localidades)
supabase/mails                  → mails de la cuenta para pegar en Supabase
supabase/pruebas                → pruebas de la base (no guardan nada)
app/page.js                     → portada
app/login, app/registro, app/nueva-clave
app/inicio/page.js              → pantalla del cliente (buscador en Fase 3)
app/panel/layout.js             → protección de sesión + barra inferior
app/panel/page.js               → Agenda (día / semana) · Mis tickets para Producción
app/panel/equipo/page.js        → Equipo en ruta (tickets, tiempos y ubicación del equipo)
app/panel/preventivos/page.js   → Mantenimientos programados: programación, resultados y planillas
lib/informePreventivo.js        → fotos, firma e informe PDF del mantenimiento programado (SQL 37)
lib/excelPreventivos.js         → Excel de mantenimientos con gráficos
app/panel/finanzas/compras      → órdenes de compra y proveedores
app/panel/finanzas/proveedores  → ficha del proveedor y su lista de precios
app/panel/finanzas/stock        → stock: existencias, movimientos, materiales, lugares y ficha con kardex
app/panel/finanzas/comisiones   → comisiones por venta: % de cada vendedor, pendientes y pagadas
app/panel/finanzas/seguimiento  → ruta de cada presupuesto y sus tickets, historial y correcciones
app/panel/finanzas/inteligencia → inteligencia de compras: indicadores, alertas, comparador y ahorro
app/panel/match                 → TaListo! Match del profesional: solicitudes, visitas, cobros y perfil
app/match                       → TaListo! Match del cliente: pedir visita, profesionales y seguimiento
app/admin/match                 → configuración comercial, operaciones, liquidaciones, devoluciones y reclamos
app/api/match                   → pagar con Mercado Pago, devoluciones y tarea diaria (servidor)
app/panel/mi-stock/page.js      → Mi stock (cada persona del equipo)
app/panel/avisos/page.js        → Avisos (campanita) y notificaciones en el celular
app/api/comprobantes/leer       → lee la foto o el PDF de un comprobante con IA (servidor)
app/api/ordenes/leer            → lee una orden de trabajo con IA y devuelve los tickets para revisar (servidor)
app/api/proveedores/leer-lista  → lee una tanda de la lista de precios de un proveedor (PDF o foto) con IA (servidor)
app/api/avisos                  → manda las notificaciones push (servidor, sin servicios pagos)
app/api/proveedores             → actualizar listas, stock al momento y mandar órdenes (servidor)
app/panel/empresa/page.js       → Mi empresa: cuentas, roles e invitaciones
app/panel/clientes/page.js      → lista de clientes
app/panel/clientes/[id]/page.js → ficha: horarios acordados, direcciones, historial
app/panel/mapa/page.js          → mapa del día y de todos los clientes
app/panel/perfil/page.js        → perfil público, zona, servicios, horario, visita técnica
app/admin/page.js               → configuración de visita/comisión y profesionales
app/terminos, app/privacidad    → términos y condiciones y política de privacidad
app/sumate                      → invitación para técnicos
app/admin/paises                → países, moneda y precios, localidades nuevas y cuentas por zona
components/                     → Mapa, formularios de turno, horario fijo y dirección, modal, íconos
lib/                            → conexión a Supabase, fechas, lógica de agenda, utilidades
```

## Notas

- **Dos marcas, una sola app:** quien entra por **taok.uy** ve **TaOK!** (Uruguay) y quien entra por **talisto.lat** ve **TaListo!** (resto de Latinoamérica). La marca la decide el dominio (`lib/marca.js`); en los componentes se usa `useMarca()` y fuera de ellos `marcaActual()`. El bot de WhatsApp y los avisos sin dominio usan la de Uruguay. Para cambiar un nombre o sumar un país, se toca solo `lib/marca.js`.
- Los montos de visita y comisión se "congelan" en cada visita al crearse: si el admin los cambia, las visitas ya agendadas no cambian.
- La ruta por calles del mapa usa el servidor público de OSRM (gratis, sin clave). Con mucho uso conviene uno propio o un plan pago.
- La app se instala desde el botón **Descargar app** (Perfil o portada) y se actualiza sola: al volver a abrirla, si hay una versión nueva publicada, se recarga.
- Los mapas usan OpenStreetMap (gratis). Para producción con mucho uso conviene pasar a un proveedor de mapas con plan gratuito (MapTiler o Stadia): es cambiar una línea en `components/Mapa.js`.

- **Pausar WhatsApp**: Admin → WhatsApp → Configuración → *WhatsApp activo*. Apagado, la app no manda ni contesta nada, descarta los avisos en cola y no muestra el número ni el usuario (portada, pie de los PDF, página de pago). Lo que llega queda guardado en Conversaciones. No toca la conexión de YCloud.
- **Cuentas de empleados** (SQL 42, Business): Perfil → Mi equipo → *Crear cuenta*. El empleado entra con usuario y contraseña, sin email, y trabaja solo en esa empresa. La contraseña se cambia desde su ficha. Necesita `SUPABASE_SERVICE_ROLE_KEY` en Vercel. Por dentro Supabase guarda un email que no existe (`usuario@equipo.taok.uy`): no crear casillas en ese subdominio.
- **Fotos de los tickets**: se sacan con la cámara dentro de la app (`components/CamaraFoto.js`); no se pueden elegir de la galería.

## Próximas fases

- **Fase 2 — Reservas**: página pública de cada profesional, el cliente elige un horario libre, carga su dirección y reserva la visita técnica.
- **Fase 3 — Buscador y presupuestos**: búsqueda por servicio y zona (con sinónimos), presupuestos con ítems, PDF y link para aceptar.
- **Fase 4 — Pagos y confianza**: Mercado Pago con pago retenido, reseñas, chat y notificaciones.
