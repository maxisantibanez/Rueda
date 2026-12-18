# Reglas de mercado

## Fuentes y unidades

- Solo el ETL consulta fuentes financieras. La web lee SQLite o Turso. Yahoo: esperar 1,5-2 s
  entre acciones y reintentar con espera creciente. Registrar errores por fuente,
  ticker y campo. Un dato ausente no equivale a cero.
- Validar `currency=CLP` y `financialCurrency` contra el catálogo. Ante
  discrepancia, investigar antes de normalizar. Conservar valores originales,
  período, instante de captura UTC, fuente y fecha del dólar.
- Dólar observado de mindicador.cl/api/dolar; respaldo: último cierre de
  CLP=X. En cada fuente elegir la última etiqueta diaria válida hasta el día
  en Santiago, sin desplazar medianoches. Solo valores finitos positivos de
  0 a 7 días inclusive. Sin dólar válido abortar antes de capturar y conservar
  la publicación anterior. Multiplicar los importes USD de resultados,
  balance y flujo trimestrales por el mismo CLP/USD de la corrida. CLP x 1.
  Nunca convertir acciones, porcentajes o ratios. Es una reexpresión a dólar
  actual, no una reconstrucción histórica. Para TTM combinar originales en
  la misma moneda y aplicar un único cambio, no sumar distintas cotizaciones.
- Dividendera: una ficha pública por nemotécnico, pausa mínima de 2,5 s,
  caché SQLite por 7 días o refresco manual. Conservar la última captura
  válida si falla, indicando antigüedad. `pago` es la fecha de pago;
  `fecha` se conserva por separado. No confundir proyecciones con pagos
  anunciados. Conservar moneda e importe publicados, sin reconvertir por
  menciones a USD en la descripción. Rendimiento de año calendario del sitio,
  no TTM ni estimación anualizada.
- Si no hay captura de Dividendera, mostrar aparte los eventos positivos
  de `Dividends` de Yahoo de los cinco años consultados, en orden descendente
  (`sources.yahoo_ex_dividends`). `ex_date` no es `payment`. El importe
  informado puede estar ajustado y no certifica la moneda de pago. No
  convertirlo ni incorporarlo a la caché de Dividendera, al yield, al
  score o a un retorno por pagos. Se mantiene `SIN_DIVIDENDERA`. Una
  caché vencida conserva su historial y su alerta, sin mezclar fuentes.

## Universo y liquidez

- El precio y `price_date` proceden de la misma última barra de la captura
  con cierre positivo finito y volumen positivo. Sin ella, ambos son nulos.
  `sources.price_observation` distingue última barra y racha final de ceros
  almacenados. Desde tres barras sin volumen positivo informado tras la
  última operación se avisa: yfinance 1.8.0 entrega 0 también cuando Yahoo
  omite el dato. Si se conserva un NULL, interrumpe la racha y mantiene
  `VOLUMEN_DESCONOCIDO` aunque una nueva racha active también el aviso. El aviso no
  cambia la elegibilidad: el límite del precio sigue siendo 7 días naturales.

- El catálogo es una selección, no el listado completo de la Bolsa. Los
  filtros IPSA (31) e IGPA (50, incluye IPSA) usan la [composición pro forma
  de MSCI para el 1 de septiembre de 2026](https://www.msci.com/downloads/documents/index/resources/proforma-index-constituents.pdf).
  No usar sus integrantes actuales para simular carteras históricas.
- Capitalización en millones de CLP: pequeña bajo 100.000, mediana desde
  100.000 hasta menos de 1.000.000 y grande desde 1.000.000. Son tramos
  propios, no clasificaciones oficiales. Para varias series se aproxima
  el total al precio de la serie observada.
- Hasta las 17:00 en Santiago se excluye la barra del día en curso para
  no mezclar volúmenes parciales con cierres. Una rueda de referencia exige
  volumen positivo en al menos dos de CHILE, COPEC, FALABELLA y SQM-B.
  Es una aproximación, no el calendario oficial. Puede excluir días con
  fallos comunes del proveedor. `as_of` es la última rueda de referencia;
  `last_trade` es la última fecha de volumen positivo de esa acción y
  `days_since_trade` son días corridos hasta la captura.
- Se guarda `sources.liquidity` con la publicación. `turnover_30_mm` y
  `turnover_90_mm` son el promedio de cierre CLP × volumen / 1.000.000 en
  las últimas 30 y 90 ruedas, incluyendo ceros almacenados. Si faltan filas
  no se calcula la ventana. `presence_90_pct` es el porcentaje de las 90
  ruedas con volumen positivo. Los ceros de yfinance también pueden reflejar
  retrasos. No equivale al monto efectivo de las operaciones ni garantiza
  ejecución al precio mostrado.
- Tramos del promedio de 30 ruedas en MM CLP: muy baja [0,5), baja [5,20),
  media [20,100), alta [100,1000), muy alta desde 1000. La liquidez no
  cambia Score v2 ni excluye empresas automáticamente. En un holding, no
  confundir descuento Graham con descuento sobre el valor de sus inversiones;
  deuda y caja consolidadas no son las de la matriz individual.

## Participaciones y descuento bruto

- Las participaciones se revisan manualmente en `etl.STAKES`. Consultadas el
  17-12-2026: [Almendral en Entel](https://informacioncorporativa.entel.cl/inversionistas/informacion-bursatil)
  (165.674.102 acciones al 30-06-2026) y [AntarChile en Empresas Copec](https://www.empresascopec.cl/wp-content/uploads/2026/11/Estados_financieros_PDF90690000_202609.pdf)
  (60,82% al 30-09-2026). Usar la cantidad exacta si se conoce, o el
  porcentaje por las acciones de la filial. No extrapolar antes de la
  consulta ni a más de un año de la fecha de propiedad.
- Ambas acciones deben ser elegibles, con acciones vigentes y un día
  común de volumen positivo en los últimos siete días corridos, inclusive.
  Usar los dos cierres de esa rueda de la misma captura. Valor bruto por
  acción = acciones de la filial en poder de la matriz × precio de la
  filial / acciones de la matriz. Descuento = 100 × (1 − precio de la
  matriz / valor bruto por acción). Si es negativo, se trata de una prima.
- `sources.stake` conserva los insumos y el resultado. No es NAV: excluye
  otras inversiones, caja, deuda, impuestos y gastos de la matriz. No suma
  dividendos por cobrar ni modifica el Score. No es una proyección.

## Fase 2: métricas y controles

- Ignorar múltiplos precalculados de Yahoo. Sumar cuatro trimestres
  consecutivos completos para flujos, usar último balance para saldos.
  Comparar YoY contra el mismo trimestre anterior (5 períodos; 8 para
  cuatro comparaciones). Marcar bases no positivas, no imputar crecimiento.
- Capitalización = cierre CLP sin ajustar x acciones vigentes; dividir por
  1.000.000 solo para mostrar MM. Verificar series múltiples. P/U, P/B y
  P/Ventas = capitalización / utilidad atribuible TTM, patrimonio de los
  accionistas e ingresos TTM respectivamente. No mostrar múltiplos con
  denominadores no positivos. ROE = utilidad TTM / patrimonio medio anual
  (`roe_method=promedio`); si falta el patrimonio de hace cuatro trimestres,
  usar el actual (`cierre`), mostrar alerta y guardar el denominador.
- No bancos: deuda neta = deuda total - efectivo y equivalentes;
  EV simplificado = capitalización + deuda neta. Dividir ambos por EBITDA
  TTM positivo. FCF yield = flujo libre TTM / capitalización.
- Graham = sqrt(22,5 x EPS TTM x BVPS), ambos positivos; margen =
  100 x (1 - precio / Graham). Mostrar insumos y fechas. Es una referencia.
- Bancos CHILE, BSANTANDER, BCI e ITAUCL: priorizar P/B, P/U, ROE y
  dividendos. No exigir ingresos industriales, EBITDA, FCF ni apalancamiento
  industrial. Holdings (incluidos COPEC, QUINENCO, ANTARCHILE e IAM):
  etiqueta Holding; un descuento estructural de 20-40% no prueba infravaloración.
- Acciones: comparar `sharesOutstanding` con `Ordinary Shares Number`
  (alternativa `Share Issued`) del último balance. Diferencia absoluta
  relativa al balance <=5%: usar Yahoo. Si supera 5%, usar la cifra mayor:
  balance con MULTI_SERIE_O_DIFERENCIA_ACCIONES o Yahoo con
  ACCIONES_YAHOO_MAYOR_A_BALANCE (posible aumento de capital). Es una aproximación con un solo
  precio para todas las series. `acciones_totales_override` en catálogo tiene
  prioridad manual; conservar ambas fuentes, diferencia y método. Sin una
  fuente, usar la otra como referencia y marcar falta de contraste.
- Por trimestre: `Operating Revenue` antes de `Total Revenue`; `Net Income
  Common Stockholders` antes de `Net Income`; `Stockholders Equity` antes de
  `Common Stock Equity`. EBITDA directo, luego `Normalized EBITDA`, luego
  `Operating Income` + depreciación y amortización del mismo período.
  Guardar fuentes por período. No mezclar bases de EBITDA en una suma.
  EPS = utilidad TTM / acciones consolidadas; BVPS = patrimonio / mismas acciones.
- `Free Cash Flow` con más de 100 días de atraso frente a resultados:
  CASHFLOW_DESACTUALIZADO, yield nulo. Incluso con menos atraso se exige
  coincidencia de los cuatro períodos para TTM. Dividend yield propio =
  100 x suma de pagos CLP en (día de corrida - 365 días, día de corrida]
  / cierre. Sin fuente válida o con moneda ambigua no asignar cero.
- VERIFICADO (verde): «Sin alertas internas» de datos, no validación externa
  ni ausencia de riesgo financiero. PARCIAL (amarillo): diferencia
  de acciones, override, falta de contraste o datos secundarios incompletos.
  REVISAR (rojo): captura esencial fallida, precio con más de 7 días,
  resultados con más de 180 días, sin acciones, patrimonio o utilidad TTM,
  moneda no validada o balance desalineado. Guardar incluso fallos; solo
  REVISAR queda fuera del ranking. Holding, pérdidas, deuda alta y elección
  de filas alternativas son contexto financiero o metadatos, no errores.

## Score v2 (heurística, no recomendación)

Cada aporte varía linealmente entre los dos extremos indicados, con piso
cero y techo igual a su peso. Porcentajes en puntos porcentuales.
`sources.score_scales` guarda los extremos y el peso de cada indicador;
`score_parts` guarda puntos sin reponderar (4 decimales), nulo si falta el
indicador, y las dos penalizaciones. `score_total` refleja `score`.

| Bloque | Puntos máximos | Escala desde cero hasta máximo |
|---|---:|---|
| Valoración | 16 + 10 + 8 + 6 | P/U 22 a 6; EV/EBITDA 14 a 5; P/B 3,5 a 0,7; margen Graham 0 a 35% |
| Valoración bancaria | 21 + 13 + 6 | P/U, P/B y margen Graham en las mismas escalas; sin EV/EBITDA |
| Calidad | 25 + 10 | ROE 0 a 20%; FCF yield 0 a 10% (bancos y Retail + Banco: yield de dividendos TTM 0 a 7%) |
| Solidez y crecimiento | 10 + 10 + 5 | deuda neta/EBITDA 5 a 0 (bancos: patrimonio/activos 0 a 10%); YoY utilidad 0 a 20%; YoY ingresos 0 a 10% |

- Si ROE < 8%, limitar el aporte P/B a 4 puntos (6,5 en bancos). No reducir
  un aporte que ya sea menor ni cambiar la cobertura. Un ROE ausente no es 0%.
- Retail + Banco (RIPLEY y FALABELLA) conserva los múltiplos y deuda de una
  empresa no bancaria. Su FCF es informativo porque incluye colocaciones y
  depósitos. Sin dividendos válidos no se vuelve al FCF. Revalorización en
  CENCOMALLS, MALLPLAZA y PARAUCO es contexto, no una penalización.
- `cobertura_score_pct` = suma de pesos con datos sobre 100. Un resultado
  de cero cuenta; un dato ausente no. Con cobertura global ≥ 65%, dividir
  los puntos de cada bloque por su propio peso disponible y multiplicar por
  100. Bloque vacío: nulo. Total base = 100 × suma de puntos / cobertura,
  no el promedio de bloques. Si faltan ambos crecimientos, 51 de 85 son
  60 puntos base. Con cobertura < 65%: `COBERTURA_INSUFICIENTE`, REVISAR,
  sin total ni sub-scores. Otros errores esenciales también impiden el total.
- Restar después de normalizar: 25 por pérdida TTM y, en no bancos,
  `min(15, max(0, 6 × (DN/EBITDA − 3,5)))` por deuda. A 3,5x son 0; a 4x,
  3; a 6x o más, 15. Si el EBITDA no es positivo y la deuda neta sí, restar
  15 en lugar de usar el múltiplo. El aviso `ALTA_DEUDA` mantiene el umbral
  de 4x, independiente de la escala de puntos. Limitar el total a 0–100,
  redondear a dos decimales y desempatar por ticker.

## Simulador histórico

- Comparar el mismo capital inicial en CLP en cada alternativa. Compra al
  primer cierre común con volumen positivo desde el inicio solicitado; en
  Graham, estrictamente **después** de la señal. Valorar al último cierre
  común hasta el final solicitado. Exigir dos ruedas distintas y una
  distancia máxima de siete días corridos a cada extremo. No reemplazar una
  empresa elegida por otra si faltan precios. Los tramos de más de siete
  días sin observaciones comunes se interrumpen en el gráfico.
- Usar Yahoo `Close` sin ajustes por dividendos. Yahoo puede reexpresar
  precios anteriores a un split, incluso con `auto_adjust=False`. Excluir
  ventanas que empiecen antes o en la fecha de un ajuste registrado, incluso
  si el ajuste es posterior a la salida. No inferir operación ni ausencia de
  splits en series antiguas sin `volume` o `split`. El volumen no garantiza
  ejecución ni profundidad. Los precios históricos pueden tener revisiones.
- Comprar acciones enteras sin reinvertir, mantener el saldo y valorar las
  acciones al cierre de salida. Sin comisiones, impuestos, inflación, costo de
  ejecución ni rentabilidad de caja. No es una orden ni un precio alcanzable
  garantizado. Ganancia por precio = cantidad × (salida − entrada).
- Los dividendos se separan del gráfico y la comparación por precio. Usar
  solo la captura vigente de Dividendera. Fecha límite informada `source_date`
  igual o posterior a la compra y anterior a `payment`, con pago efectivo
  hasta la salida inclusive. Sin convertir USD ni sumar fechas ex de Yahoo.
  Un historial ausente, vencido o un pago no verificable impiden comparar
  los totales con dividendos. Un cero con historial indica que no se
  encontraron pagos admisibles, no que la fuente sea exhaustiva.
- El archivo `web/src/lib/graham.json` conserva 125 observaciones de seis
  informes “Antecedentes Financieros” de la Bolsa de Santiago (enlaces en
  `url`). Muestra fija de 24 nemotécnicos actuales, con sesgo de supervivencia;
  no es la composición histórica del IPSA. Para actualizar, guardar cada
  corte por separado, sin sobrescribir los anteriores. Registrar fecha de
  balance, publicación de cada emisor y señal posterior al informe. Usar
  precio de cierre del trimestre, P/U de 12 meses y valor libro por acción
  del mismo documento. Verificar serie, escala y concordancia del cierre
  histórico con Yahoo. Omitir filas ambiguas o con denominadores no positivos.
- EPS estimada = cierre del informe / P/U publicado (redondeado); no usar la
  utilidad acumulada de un trimestre como si fuera anual. Calcular Graham con
  ese EPS y el valor libro del informe. Compararlo con el último cierre con
  volumen hasta la señal (antigüedad máxima siete días). Elegir márgenes
  **mayores o iguales** al mínimo. Dividir el capital en partes iguales sin
  rebalanceo. Los plazos de 3, 6 y 12 meses se cuentan desde la señal.
  No intervienen el Score actual ni los dividendos futuros. Las ventanas
  pueden solaparse; no son ensayos independientes ni una proyección.

## Controles derivados del piloto (15-12-2026)

- En SQM-B las cantidades difieren por un factor de dos. Usar el balance
  como referencia, no duplicar automáticamente. No exigir EBIT a bancos.
- Excluir del TTM actual los flujos con último período anterior al de resultados.
  Cuatro observaciones de 2025 no cubren septiembre de 2026.
