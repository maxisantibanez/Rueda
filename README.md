# Rueda · Bolsa de Santiago

Screener de análisis fundamental para 78 acciones chilenas. Compara precios,
balances y dividendos, revisa los cálculos del score y registra tesis personales.
La interfaz y las rutas `/api` se ejecutan juntas en Next.js. Python descarga
los datos por separado. Consulta [las reglas de cálculo](BUSINESS_RULES.md)
y [la guía de Turso, GitHub Actions y Vercel](DEPLOY.md).

**[Abrir Rueda](https://rueda-inky.vercel.app)** · [Guía de seguimiento y privacidad](SEGUIMIENTO.md)

El screener es público. En la web de producción, el PIN desbloquea una
única lista privada y sus notas, sin registro de usuarios. Compartir el
enlace no comparte la lista; compartir el PIN sí permite verla y editarla.

## Inicio local (PowerShell)

Usa Python 3.13 y Node.js 24. Desde la raíz del proyecto, sin variables
de Turso ni GitHub, prepara SQLite y la web:

```powershell
py -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python etl.py
Set-Location web
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Abre http://127.0.0.1:3000. Tras la primera instalación basta `npm.cmd start`
en `web/`. Para desarrollo usa `npm.cmd run dev`. La base no se incluye
en Git. Si ya existe una corrida publicada, puedes omitir la descarga inicial.
`api.py` es la API local anterior, opcional; no se usa en el despliegue.

## ETL y pruebas desde la raíz

```powershell
.\.venv\Scripts\python -m unittest -v
.\.venv\Scripts\python etl.py
.\.venv\Scripts\python etl.py --report
```

`etl.py` recorre `catalog.csv`, solicita cinco años de cierres y volúmenes y los estados
trimestrales disponibles. Acepta `--refresh-dividends`. `--report` solo
lee la última corrida de métricas local. `data/etl.log` incluye el detalle
por fuente; `data/ranking.txt` contiene los estados, alertas y Top 10.
Los valores monetarios en `metrics` son CLP salvo `market_cap_mm`. Fechas
de captura en UTC, ventana de dividendos en días de Santiago. Los campos
`sources`, `trend`, `alerts` y `score_parts` son JSON. El catálogo admite
un entero positivo opcional en `acciones_totales_override`; dejar vacío
para aplicar la comparación automática. No ejecutar dos ETL a la vez.

Para incorporar las nuevas acciones y la liquidez, ejecuta una actualización
completa (sin `--recalculate`). El mismo catálogo se usa en el cron de
GitHub Actions. No hace falta migrar tablas. El recálculo local conserva las
acciones y la liquidez de la publicación original. El listado y la ficha
exponen `liquidity` (nulo en capturas antiguas); los montos diarios se
expresan en millones de CLP. Las referencias IPSA e IGPA se mantienen en
`web/src/app/universe.ts` con su fecha y fuente; no se actualizan por cron.

Una actualización completa también recupera fechas exdividendo de Yahoo
para las fichas sin historial de Dividendera (`has_ex_dividends`). Son
eventos de referencia, no pagos confirmados. Las fichas de ALMENDRAL y
ANTARCHILE muestran, si hay cierres comparables, el descuento bruto frente
a su participación principal. El recálculo conserva estos datos de la
captura original; ver [fuentes y límites](BUSINESS_RULES.md).

## Simulador histórico

Abre `/simulador` desde la navegación o “Simular inversión” en una ficha.
Compara dos acciones por precio, o una cartera de margen Graham frente a
una acción. Los pagos en CLP se presentan aparte. La muestra Graham tiene
seis cortes históricos y no reconstruye el Score v2. Ver [metodología](BUSINESS_RULES.md#simulador-histórico).

La primera vez se requiere un ETL **completo**, no `--recalculate`: añade
`prices.volume` y `prices.split` a SQLite/Turso y carga los datos de Yahoo.
La consulta es de solo lectura en Next.js. `GET /api/simulation` entrega
el catálogo y las fechas. Para simular, usa `from` y `to` (AAAA-MM-DD),
`capital` (CLP enteros), `benchmark` y una de dos alternativas: `stock`
o `threshold` (porcentaje; `from` debe ser una señal del catálogo).
Ejemplo: `/api/simulation?stock=ALMENDRAL&benchmark=ENTEL&capital=800000&from=2025-12-11&to=2026-12-11`.
Pruebas del motor desde la raíz: `node --test web/simulation.test.mjs` (Node 24).

## Datos y privacidad

En la raíz, `.\.venv\Scripts\python.exe etl.py --recalculate` migra el
esquema y recalcula la última captura completa de fase 2 en una transacción,
sin internet, con su dólar y su día originales. Si se parte sin datos
ejecutar `etl.py` sin opciones. Solo se muestran corridas publicadas.

`etl.py` usa Turso si recibe `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN`.
`--report` y `--recalculate` operan solo sobre SQLite local. Para aplicar
una nueva calibración a la última publicación de Turso, configura ambas
variables en PowerShell como en [DEPLOY.md](DEPLOY.md) y ejecuta
`.\.venv\Scripts\python.exe etl.py --recalculate-turso`. Usa los indicadores
ya publicados en Turso, sin descargar precios ni copiar una base local.
No modifica notas. El ETL diario también aplica la nueva fórmula.
Python lee el
entorno del proceso; Next.js admite `web/.env.local`. Consulta ambas plantillas
`.env.example`. No expongas el modo local sin PIN a la red.
El menú de **Actualizar datos** permite ignorar la caché de dividendos.
Consulta `/api/etl/status` para ver el estado de la tarea.

El screener inicia con solo elegibles. Ver todas incluye REVISAR.
Las medianas usan los valores no nulos de las elegibles del mismo sector
del catálogo local, incluida la propia acción si corresponde. Seguimiento
muestra acciones con estado distinto de Sin revisar; las notas Markdown se
guardan al pulsar Guardar. Respaldar el archivo SQLite con los procesos
detenidos para conservar las tesis y el historial.
