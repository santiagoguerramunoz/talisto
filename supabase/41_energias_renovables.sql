-- =====================================================================
--  TaOK! / TaListo!  ·  41 · ENERGÍAS RENOVABLES
--  · 4 modelos de planilla nuevos para todas las cuentas Business:
--    fotovoltaico conectado a la red, fotovoltaico con baterías,
--    turbina eólica y colector / termotanque solar.
--  · 3 tipos de equipo nuevos: FV-001, EOL-001 y SOL-001.
--  · No toca las planillas, los equipos ni los tickets que ya existen,
--    y no agrega rubros a Match (los modelos quedan en Electricidad y
--    Sanitaria).
--  · Los valores que dependen de cada instalación van SIN rango: los
--    completa cada empresa según el proyecto y el manual del fabricante.
--  Correr COMPLETO en Supabase > SQL Editor > New query > Run
--  (después del 40). Se puede correr más de una vez.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.planillas_modelo') is null or to_regclass('public.equipo_tipos') is null
     or to_regprocedure('public._tipos_base()') is null then
    raise exception 'Primero corré 36_mantenimiento_preventivo.sql y 38_equipos.sql';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Modelos de planilla
-- ---------------------------------------------------------------------
insert into public.planillas_modelo (slug, nombre, rubros, orden, items) values
('fotovoltaico-red', 'Fotovoltaico conectado a la red', array['electricidad'], 10, $j$[
  {"tipo":"check","titulo":"Zona segura y corte de CA y CC antes de intervenir","ayuda":"Con luz, los paneles siguen dando tensión aunque el inversor esté apagado. No abrir conectores MC4 con carga"},
  {"tipo":"check","titulo":"Paneles sin roturas, puntos quemados ni delaminación"},
  {"tipo":"opcion","titulo":"Suciedad de los paneles","opciones":["Limpios","Suciedad leve","Muy sucios"]},
  {"tipo":"check","titulo":"Limpieza de paneles","ayuda":"Con los paneles fríos y agua sin presión. Si no se hizo, marcar no aplica"},
  {"tipo":"check","titulo":"Sin sombras nuevas (árboles, antenas, construcciones)"},
  {"tipo":"check","titulo":"Estructura, anclajes y grapas firmes y sin corrosión"},
  {"tipo":"check","titulo":"Techo sin filtraciones en los puntos de fijación"},
  {"tipo":"check","titulo":"Cables y conectores MC4 sin daños ni calentamiento"},
  {"tipo":"numero","titulo":"Tensión de circuito abierto, string 1 (Voc)","unidad":"V","ayuda":"Comparar con el valor del proyecto y con los otros strings. Agregar un ítem por cada string"},
  {"tipo":"numero","titulo":"Corriente de operación, string 1","unidad":"A","ayuda":"Medir con pinza de CC. Comparar strings iguales con la misma radiación"},
  {"tipo":"numero","titulo":"Resistencia de aislación del lado CC","unidad":"MΩ","min":1,"obligatorio":false,"ayuda":"Con megóhmetro, el inversor desconectado y la tensión de ensayo que corresponda al sistema"},
  {"tipo":"check","titulo":"Continuidad de tierra en marcos y estructura"},
  {"tipo":"numero","titulo":"Resistencia de puesta a tierra","unidad":"Ω","obligatorio":false,"ayuda":"Completar el máximo según el proyecto"},
  {"tipo":"check","titulo":"Descargadores de sobretensión en buen estado (CC y CA)"},
  {"tipo":"check","titulo":"Seccionador de CC, fusibles y térmicas"},
  {"tipo":"check","titulo":"Prueba del diferencial (botón de test)"},
  {"tipo":"check","titulo":"Ajuste de bornes en tableros de CC y CA"},
  {"tipo":"check","titulo":"Inversor sin alarmas ni errores"},
  {"tipo":"check","titulo":"Ventilación y filtros del inversor limpios"},
  {"tipo":"numero","titulo":"Tensión de CA en el inversor (fase - neutro)","unidad":"V","min":207,"max":253},
  {"tipo":"numero","titulo":"Potencia de salida en el momento","unidad":"kW"},
  {"tipo":"numero","titulo":"Energía total generada (contador del inversor)","unidad":"kWh"},
  {"tipo":"check","titulo":"El inversor se desconecta al cortar la red","ayuda":"Bajar la térmica de CA: el inversor tiene que dejar de generar enseguida"},
  {"tipo":"check","titulo":"Monitoreo remoto / app del cliente funcionando"},
  {"tipo":"texto","titulo":"Códigos de error y pendientes para cotizar","obligatorio":false}
]$j$::jsonb),
('fotovoltaico-baterias', 'Fotovoltaico con baterías', array['electricidad'], 11, $j$[
  {"tipo":"check","titulo":"Zona segura y corte de CC, baterías y CA antes de intervenir","ayuda":"Las baterías y los paneles siguen con tensión con el inversor apagado. Usar herramientas aisladas y no puentear bornes"},
  {"tipo":"check","titulo":"Paneles sin roturas ni puntos quemados"},
  {"tipo":"opcion","titulo":"Suciedad de los paneles","opciones":["Limpios","Suciedad leve","Muy sucios"]},
  {"tipo":"check","titulo":"Estructura, anclajes y grapas firmes y sin corrosión"},
  {"tipo":"check","titulo":"Cables y conectores MC4 sin daños ni calentamiento"},
  {"tipo":"numero","titulo":"Tensión de los paneles en el regulador","unidad":"V"},
  {"tipo":"numero","titulo":"Corriente de carga del regulador","unidad":"A"},
  {"tipo":"opcion","titulo":"Tipo de batería","opciones":["Litio","Plomo-ácido abierta","AGM / Gel"]},
  {"tipo":"numero","titulo":"Tensión del banco de baterías","unidad":"V","ayuda":"Completar mínimo y máximo según el banco (12, 24 o 48 V) y el tipo de batería"},
  {"tipo":"numero","titulo":"Estado de carga","unidad":"%","obligatorio":false},
  {"tipo":"numero","titulo":"Mayor diferencia de tensión entre baterías","unidad":"V","obligatorio":false},
  {"tipo":"numero","titulo":"Temperatura de las baterías","unidad":"°C","obligatorio":false,"ayuda":"Completar el rango según el fabricante"},
  {"tipo":"check","titulo":"Baterías sin hinchazón, pérdidas ni sulfato en los bornes"},
  {"tipo":"check","titulo":"Nivel de electrolito","ayuda":"Solo plomo-ácido abierta, con agua destilada, lentes y guantes. En las demás, no aplica"},
  {"tipo":"check","titulo":"Ventilación del lugar de las baterías"},
  {"tipo":"check","titulo":"BMS / regulador sin alarmas"},
  {"tipo":"check","titulo":"Fusibles y seccionadores de batería y paneles"},
  {"tipo":"check","titulo":"Ajuste de bornes y conexiones"},
  {"tipo":"check","titulo":"Puesta a tierra y descargadores de sobretensión"},
  {"tipo":"check","titulo":"Inversor sin alarmas y con la ventilación limpia"},
  {"tipo":"numero","titulo":"Tensión de salida del inversor","unidad":"V","min":207,"max":253},
  {"tipo":"check","titulo":"Prueba de respaldo: alimenta las cargas sin red","ayuda":"Avisar al cliente antes del corte. Si no tiene red, probar con las cargas habituales"},
  {"tipo":"texto","titulo":"Códigos de error y pendientes para cotizar","obligatorio":false}
]$j$::jsonb),
('turbina-eolica', 'Turbina eólica', array['electricidad'], 12, $j$[
  {"tipo":"check","titulo":"Turbina frenada y bloqueada antes de intervenir","ayuda":"No subir ni bajar la torre con viento por encima del límite del fabricante o con tormenta"},
  {"tipo":"check","titulo":"Equipo de trabajo en altura revisado","ayuda":"Arnés, doble cabo y línea de vida. Si se trabaja desde el piso, no aplica"},
  {"tipo":"numero","titulo":"Velocidad del viento durante la visita","unidad":"m/s","ayuda":"Completar el máximo de trabajo según el fabricante"},
  {"tipo":"check","titulo":"Palas sin fisuras, golpes ni desgaste en el borde"},
  {"tipo":"check","titulo":"Tornillos de palas y buje con el torque del fabricante"},
  {"tipo":"opcion","titulo":"Ruidos o vibraciones al girar","opciones":["Normal","Ruido leve","Vibra o golpea"]},
  {"tipo":"check","titulo":"Rodamientos sin juego y lubricados"},
  {"tipo":"check","titulo":"Orientación al viento: gira libre (cola / yaw)"},
  {"tipo":"check","titulo":"Freno: detiene la turbina"},
  {"tipo":"check","titulo":"Protección por exceso de velocidad"},
  {"tipo":"check","titulo":"Escobillas y anillos rozantes","ayuda":"Si el modelo no tiene, no aplica"},
  {"tipo":"check","titulo":"Multiplicadora sin pérdidas y nivel de aceite","ayuda":"Si es de acople directo, no aplica"},
  {"tipo":"check","titulo":"Torre sin corrosión, fisuras ni deformaciones"},
  {"tipo":"check","titulo":"Bulones de torre y base con el torque del fabricante"},
  {"tipo":"check","titulo":"Riendas, tensores y anclajes","ayuda":"Si la torre es autoportante, no aplica"},
  {"tipo":"check","titulo":"Base de hormigón sin fisuras ni hundimientos"},
  {"tipo":"check","titulo":"Cable de bajada sin torsión ni daños"},
  {"tipo":"check","titulo":"Pararrayos y descargadores de sobretensión"},
  {"tipo":"numero","titulo":"Resistencia de puesta a tierra","unidad":"Ω","obligatorio":false,"ayuda":"Completar el máximo según el proyecto"},
  {"tipo":"numero","titulo":"Tensión entre fases del generador","unidad":"V","obligatorio":false,"ayuda":"Las tres fases tienen que dar parecido. Cambia con la velocidad de giro"},
  {"tipo":"check","titulo":"Controlador / inversor sin alarmas"},
  {"tipo":"check","titulo":"Resistencia de descarga (dump load) funcionando","ayuda":"Si el sistema no tiene, no aplica"},
  {"tipo":"numero","titulo":"Potencia de salida en el momento","unidad":"kW","obligatorio":false},
  {"tipo":"numero","titulo":"Energía total generada","unidad":"kWh","obligatorio":false},
  {"tipo":"texto","titulo":"Pendientes y repuestos para cotizar","obligatorio":false}
]$j$::jsonb),
('solar-termico', 'Colector / termotanque solar', array['sanitaria'], 13, $j$[
  {"tipo":"check","titulo":"Zona segura y sistema frío antes de intervenir","ayuda":"El agua y los tubos pueden quemar. Cortar la resistencia eléctrica y tapar el colector"},
  {"tipo":"check","titulo":"Tubos o placa sin roturas ni condensación"},
  {"tipo":"check","titulo":"Limpieza del colector"},
  {"tipo":"check","titulo":"Estructura y anclajes firmes y sin corrosión"},
  {"tipo":"check","titulo":"Sin pérdidas en tanque, cañerías y uniones"},
  {"tipo":"check","titulo":"Aislación térmica de las cañerías"},
  {"tipo":"check","titulo":"Válvula de seguridad y venteo"},
  {"tipo":"opcion","titulo":"Ánodo de magnesio","opciones":["Bueno","Gastado","Se cambió","No tiene"]},
  {"tipo":"numero","titulo":"Temperatura del agua en el tanque","unidad":"°C"},
  {"tipo":"numero","titulo":"Presión del circuito","unidad":"bar","obligatorio":false,"ayuda":"Solo sistemas presurizados"},
  {"tipo":"check","titulo":"Bomba y controlador solar","ayuda":"Si es por termosifón, no aplica"},
  {"tipo":"check","titulo":"Líquido anticongelante","ayuda":"Si el sistema no usa, no aplica"},
  {"tipo":"check","titulo":"Resistencia de apoyo, termostato y puesta a tierra"},
  {"tipo":"check","titulo":"Válvula mezcladora de agua caliente","ayuda":"Si no tiene, no aplica"},
  {"tipo":"texto","titulo":"Pendientes para cotizar","obligatorio":false}
]$j$::jsonb)
on conflict (slug) do update set nombre = excluded.nombre, rubros = excluded.rubros, orden = excluded.orden, items = excluded.items;

-- ---------------------------------------------------------------------
-- 2. Tipos de equipo (códigos FV-001, EOL-001, SOL-001)
--    Van antes de Tablero y de Bomba / tanque para que "termotanque
--    solar" o "generador eólico eléctrico" no caigan en esos tipos.
-- ---------------------------------------------------------------------
create or replace function public._tipos_base()
returns table (prefijo text, nombre text, clave text, orden int) language sql immutable as $$
  values ('CCTV', 'Cámaras (CCTV)', 'cámar|camar|cctv|dvr|nvr', 1),
         ('ALM',  'Alarma', 'alarm', 2),
         ('PIS',  'Piscina', 'piscin|pileta', 3),
         ('AA',   'Aire acondicionado', 'aire|split|clima', 4),
         ('FV',   'Sistema fotovoltaico', 'fotovolt|panel solar|paneles solares|inversor solar', 5),
         ('EOL',  'Turbina eólica', 'eólic|eolic|aerogenerador', 6),
         ('SOL',  'Colector / termotanque solar', 'termotanque solar|colector|solar térmic|solar termic', 7),
         ('TAB',  'Tablero eléctrico', 'tablero|eléctric|electric', 8),
         ('POR',  'Portón automático', 'port[oó]n|portones', 9),
         ('REF',  'Refrigeración', 'refrig|cámara de frío|frio|frío', 10),
         ('BOM',  'Bomba / tanque', 'bomba|tanque|sanitari', 11),
         ('GEN',  'Otro equipo', '', 12);
$$;

-- A las cuentas que ya tienen sus tipos se les suman los tres nuevos
-- (si alguna ya usa ese prefijo, se respeta el suyo)
insert into public.equipo_tipos (profesional_id, prefijo, nombre, orden)
select c.profesional_id, b.prefijo, b.nombre, b.orden
  from (select distinct profesional_id from public.equipo_tipos) c
 cross join public._tipos_base() b
 where b.prefijo in ('FV', 'EOL', 'SOL')
on conflict (profesional_id, prefijo) do nothing;

commit;

-- Control: tiene que devolver 4 filas (25, 23, 25 y 15 ítems)
select nombre, jsonb_array_length(items) as items from public.planillas_modelo
 where slug in ('fotovoltaico-red', 'fotovoltaico-baterias', 'turbina-eolica', 'solar-termico') order by orden;
