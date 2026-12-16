# Reglas de mercado

## Fuentes y unidades

- Solo el ETL consulta fuentes financieras. La web lee SQLite o Turso. Yahoo: esperar 1,5-2 s
  entre acciones y reintentar con espera creciente. Registrar errores por fuente,
  ticker y campo. Un dato ausente no equivale a cero.
- Validar `currency=CLP` y `financialCurrency` contra el catálogo. Ante
  discrepancia, investigar antes de normalizar. Conservar valores originales,
  período, instante de captura UTC, fuente y fecha del dólar.
- Dólar observado de mindicador.cl/api/dolar; respaldo: último cierre de
  CLP=X. Solo valores positivos recientes (máximo 7 días). Sin dólar válido
  no publicar conversiones USD. Multiplicar los importes USD de resultados,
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
- VERIFICADO (verde): sin incidencias de datos. PARCIAL (amarillo): diferencia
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

## Controles derivados del piloto (15-12-2026)

- En SQM-B las cantidades difieren por un factor de dos. Usar el balance
  como referencia, no duplicar automáticamente. No exigir EBIT a bancos.
- Excluir del TTM actual los flujos con último período anterior al de resultados.
  Cuatro observaciones de 2025 no cubren septiembre de 2026.
