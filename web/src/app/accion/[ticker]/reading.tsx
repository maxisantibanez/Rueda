import Link from "next/link";
import { type Detail, type Num, date, money, num, pct } from "../../market";
import { liquidityBand } from "../../universe";

const alerts: Record<string, string> = {
  COBERTURA_INSUFICIENTE: "Los datos disponibles no cubren el 65% del score.",
  ACCIONES_SIN_CONTRASTE: "Solo una fuente informa el número de acciones.",
  ACCIONES_MANUALES: "El número de acciones se ingresó manualmente.",
  ACCIONES_YAHOO_MAYOR_A_BALANCE:
    "Yahoo informa más acciones que el balance. Comprueba si hubo un aumento de capital.",
  MULTI_SERIE_O_DIFERENCIA_ACCIONES:
    "Las fuentes discrepan sobre el total de acciones. Puede haber varias series.",
  SIN_DIVIDENDERA: "Dividendera no confirmó el historial de pagos. Esto no implica que no haya dividendos.",
  SIN_YIELD_CALENDARIO: "Falta el rendimiento del año calendario.",
  DIVIDENDOS_VENCIDOS: "El historial de dividendos no está al día.",
  MONEDA_DIVIDENDO_NO_CLP: "Hay dividendos cuya moneda no se pudo confirmar en pesos.",
  SIN_SNAPSHOT: "Falta la última captura financiera.",
  PRECIO_AUSENTE_O_ANTIGUO: "No hay un precio reciente.",
  RESULTADOS_AUSENTES_O_ANTIGUOS: "Faltan resultados recientes.",
  BALANCE_NO_ALINEADO: "El balance y los resultados no corresponden al mismo cierre.",
  SIN_ACCIONES: "Falta el número de acciones.",
  SIN_PATRIMONIO: "No se informó el patrimonio.",
  PATRIMONIO_NO_POSITIVO: "El patrimonio es cero o negativo.",
  YOY_NO_DISPONIBLE_INCOME: "No se puede comparar la utilidad con el mismo trimestre del año anterior.",
  YOY_NO_DISPONIBLE_REVENUE: "No se pueden comparar las ventas con el mismo trimestre del año anterior.",
  SIN_UTILIDAD_TTM: "No hay cuatro trimestres consecutivos de utilidad para calcular el total anual.",
  UTILIDAD_NEGATIVA: "La empresa acumuló pérdidas en los últimos doce meses.",
  SIN_INGRESOS_TTM: "No hay cuatro trimestres de ingresos comparables.",
  ROE_PATRIMONIO_CIERRE: "El ROE usa el patrimonio de cierre porque falta el promedio.",
  SIN_ROE: "No se pudo calcular la rentabilidad del patrimonio.",
  SIN_ACTIVOS: "No se pudo comprobar el total de activos.",
  SIN_DEUDA_NETA: "Faltan datos de deuda o caja.",
  SIN_EBITDA_TTM: "No se pudo calcular el EBITDA anual.",
  ALTA_DEUDA: "La deuda supera cuatro veces el EBITDA o hay deuda neta con EBITDA no positivo.",
  CASHFLOW_DESACTUALIZADO: "El flujo de caja está atrasado frente a los resultados.",
  SIN_FCF_TTM: "Faltan datos para calcular el flujo de caja libre anual.",
  HOLDING: "La empresa controla otras sociedades y puede cotizar con descuento permanente.",
};

export function Alerts({ items }: { items: string[] }) {
  if (!items.length) return <p>Sin alertas</p>;
  return (
    <ul className="list-disc pl-4 space-y-1">
      {items.map((code, i) => (
        <li key={i} title={code}>
          {alerts[code] ??
            (code.startsWith("CAPTURA:")
              ? "Falló la descarga de datos. Revisa las fuentes originales."
              : code)}
        </li>
      ))}
    </ul>
  );
}

function bookDiscount(pb: number) {
  const gap = Math.abs(pb - 1) * 100;
  if (gap < 0.5) return "Cerca del valor contable";
  return `${num(gap, 0)}% ${pb < 1 ? "bajo" : "sobre"} su valor contable`;
}

export function interpretation(key: string, v: Num, graham: Num) {
  if (v == null) return "Sin dato comparable";
  switch (key) {
    case "pe":
      return `≈ ${num(v, 1)} años de utilidades`;
    case "pb":
      return bookDiscount(v);
    case "roe":
      return `Rentabilidad ${v < 8 ? "baja" : v <= 15 ? "moderada" : "alta"} sobre patrimonio`;
    case "margin":
      return `Precio ${v > 0 ? "bajo" : v < 0 ? "sobre" : "igual a"} la referencia Graham ($${num(graham, 0)})`;
    case "dividend_yield_ttm_pct":
      return "Pagos de los últimos 12 meses";
    case "ps":
      return `$${num(v)} por $1 de ventas`;
    case "ev_ebitda":
      return `${num(v, 1)} veces el EBITDA anual`;
  }
}

function valuation(s: Detail) {
  const book =
    s.pb == null
      ? "no hay valor libro comparable"
      : `se pagan $${num(1000 * s.pb, 0)} por cada $1.000 de patrimonio`;
  if (s.pe == null)
    return `${(s.income_ttm ?? 0) < 0 ? "Con pérdidas no hay P/U válido" : "No hay P/U comparable"}; ${book}.`;
  const med = s.medians.pe;
  const comparison =
    med == null || s.sector_count < 2
      ? ""
      : `, ${Math.abs(med - s.pe) < 0.05 ? "cerca de" : s.pe < med ? "bajo" : "sobre"} la mediana del sector (${num(med, 1)}x)`;
  return `El precio equivale a ${num(s.pe, 1)} años de utilidades actuales${comparison}; ${book}.`;
}

function earnings(s: Detail) {
  const roe =
    s.roe == null
      ? "No hay ROE disponible"
      : `La empresa ${s.roe < 0 ? "perdió" : "ganó"} $${num(Math.abs(s.roe), 1)} por cada $100 de patrimonio`;
  const yieldTTM = s.dividend_yield_ttm_pct;
  const paid =
    yieldTTM == null
      ? "no se pudieron verificar los dividendos"
      : `los dividendos de los últimos 12 meses equivalen al ${num(yieldTTM, 1)}% del precio`;
  return `${roe}; ${paid}.`;
}

function debt(s: Detail) {
  if (s.es_holding)
    return "El balance consolidado incluye filiales. Revisa por separado la deuda de la matriz y los dividendos que recibe para pagarla.";
  if (s.es_banco)
    return "En un banco los depósitos financian los créditos; revisa el capital y la morosidad en vez de deuda sobre EBITDA.";
  if (s.ebitda_ttm != null && s.ebitda_ttm <= 0 && (s.net_debt ?? 0) > 0)
    return "La deuda es exigente: hay deuda neta y el EBITDA no es positivo.";
  if (s.leverage == null)
    return "Falta un EBITDA positivo o una cifra de deuda neta para evaluar la carga financiera.";
  if (s.leverage < 0) return "La empresa tiene más caja que deuda financiera.";
  const level = s.leverage < 2 ? "baja" : s.leverage <= 3.5 ? "moderada" : "exigente";
  return `La carga es ${level}: la deuda neta equivale a ${num(s.leverage, 2)} veces el EBITDA anual.`;
}

function review(s: Detail) {
  const checks: string[] = [];
  if (s.industry_tag?.includes("Revalorización"))
    checks.push("distingue los arriendos de las ganancias contables por tasación de los centros comerciales");
  if (s.industry_tag === "Retail + Banco")
    checks.push(
      "separa la tienda del banco porque los créditos y depósitos alteran el flujo de caja consolidado",
    );
  if (s.nemo === "ALMENDRAL" || s.nemo === "ANTARCHILE")
    checks.push(
      "compara el valor de su participación con la capitalización del holding, descontando la deuda neta de la matriz. El margen Graham no mide ese descuento",
    );
  else if (s.es_holding)
    checks.push("comprueba si el holding suele cotizar con descuento frente al valor de sus inversiones");
  if (s.sector === "Construcción")
    checks.push("contrasta la cartera de obras contratadas con los márgenes y el efectivo cobrado");
  if (s.sector === "Pesca y acuicultura")
    checks.push("revisa los precios de exportación y cómo los costos sanitarios afectan el margen");
  if (s.sector === "Previsión")
    checks.push("separa los ingresos por comisiones del rendimiento de las inversiones propias");
  if (s.data_alerts.includes("MULTI_SERIE_O_DIFERENCIA_ACCIONES"))
    checks.push("verifica si el balance suma dos series de acciones con precios distintos");
  if (["COPEC", "SQM-B", "CMPC", "CAP"].includes(s.nemo))
    checks.push("considera cómo el ciclo de las materias primas afecta sus ganancias");
  if (checks.length) return `Antes de invertir, ${checks.join(" y ")}.`;
  if (s.data_alerts.includes("SIN_UTILIDAD_TTM"))
    return "Comprueba los trimestres faltantes en la CMF antes de comparar utilidades anuales.";
  if (s.es_banco)
    return "Revisa cuánto ha reservado el banco para cubrir créditos que podrían quedar impagos.";
  if (s.financial_alerts.includes("ALTA_DEUDA"))
    return "Comprueba cuánto debe pagar este año y si la caja alcanza para cubrir los vencimientos.";
  if (s.data_alerts.includes("ACCIONES_YAHOO_MAYOR_A_BALANCE"))
    return "Verifica si hubo un aumento de capital: Yahoo informa más acciones que el último balance.";
  if (s.data_alerts.some((code) => code.startsWith("YOY_NO_DISPONIBLE")))
    return "Consulta el trimestre del año anterior en la CMF para comprobar si el negocio creció.";
  const issue = s.data_alerts.find((code) => alerts[code] && code !== "ROE_PATRIMONIO_CIERRE");
  if (issue) return alerts[issue].split(". ")[0].replace(/\.$/, "") + ".";
  if (s.roe_method === "cierre") return alerts.ROE_PATRIMONIO_CIERRE;
  return "Contrasta las utilidades con el efectivo generado y revisa si hubo ingresos excepcionales.";
}

export function QuickReading({ s }: { s: Detail }) {
  const stake = s.sources.stake;
  const underlying = s.nemo === "ALMENDRAL" ? "ENTEL" : s.nemo === "ANTARCHILE" ? "COPEC" : null;
  const liq = s.liquidity;
  return (
    <article className="quickReading mb-4">
      <h2>Lectura rápida en palabras simples</h2>
      {s.data_alerts.includes("SIN_UTILIDAD_TTM") && <p className="warn">{alerts.SIN_UTILIDAD_TTM}</p>}
      {s.financial_alerts.includes("ALTA_DEUDA") && <p className="warn">{alerts.ALTA_DEUDA}</p>}
      <dl>
        {[
          ["Precio", valuation(s)],
          ["Rentabilidad", earnings(s)],
          ["Deuda", debt(s)],
          ["Qué revisar", review(s)],
        ].map(([label, text]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{text}</dd>
          </div>
        ))}
        {underlying && (
          <div>
            <dt>Participación</dt>
            <dd>
              {stake ? (
                <>
                  Al {date(stake.price_date)}, cada acción de {s.nemo} cotizaba a {money(stake.parent_price)}{" "}
                  y representaba {money(stake.gross_per_share)} en {underlying}.{" "}
                  <strong>
                    {stake.discount_pct >= 0 ? "Descuento bruto" : "Prima bruta"} de{" "}
                    {pct(Math.abs(stake.discount_pct))}.
                  </strong>{" "}
                  No incluye otros activos, deuda, impuestos ni gastos de la matriz.
                  <details className="my-2">
                    <summary className="underline">Ver cálculo y fuente</summary>
                    <p className="hint mt-2">
                      Participación al {date(stake.ownership_date)}: {pct(stake.ownership_pct)} según{" "}
                      <a className="underline" href={stake.source} target="_blank" rel="noreferrer">
                        {underlying}
                      </a>
                      . Se usa el último cierre con volumen positivo en ambas acciones.
                    </p>
                    <p>
                      {stake.held_shares
                        ? `${num(stake.held_shares, 0)} acciones de ${underlying}`
                        : `(${num(stake.asset_shares, 0)} × ${pct(stake.ownership_pct)})`}{" "}
                      × {money(stake.asset_price)} / {num(s.shares, 0)} = {money(stake.gross_per_share)}.
                    </p>
                    <p className="hint">
                      La diferencia se calcula sobre el valor bruto. No es un precio objetivo ni una
                      rentabilidad esperada.
                    </p>
                  </details>
                </>
              ) : (
                <>Sin comparación bruta vigente. </>
              )}
              Ambas acciones comparten exposición al mismo negocio.{" "}
              <Link className="underline" href={`/accion/${underlying}`}>
                Ver ficha de {underlying}
              </Link>
            </dd>
          </div>
        )}
        <div>
          <dt>Liquidez</dt>
          <dd>
            {liq?.turnover_30_mm == null ? (
              "Sin datos para 30 ruedas."
            ) : (
              <>
                <strong>{liquidityBand(liq.turnover_30_mm)}</strong>: ${num(liq.turnover_30_mm)} millones
                diarios estimados en 30 ruedas al {date(liq.as_of ?? "")}.
              </>
            )}{" "}
            {liq?.turnover_90_mm != null && (
              <>
                En 90 ruedas: ${num(liq.turnover_90_mm)} millones diarios y volumen positivo en el{" "}
                {pct(liq.presence_90_pct ?? null)} de las ruedas.{" "}
              </>
            )}
            {liq?.last_trade && (
              <>
                Última operación informada: {date(liq.last_trade)} ({liq.days_since_trade}{" "}
                {liq.days_since_trade === 1 ? "día" : "días"} antes de la captura).
              </>
            )}
            {liq && (
              <p className="hint">
                Estimación con cierres y volúmenes de Yahoo. yfinance entrega 0 también cuando Yahoo omite el dato.
                Verifica las puntas de compra y venta con tu corredora.
              </p>
            )}
          </dd>
        </div>
      </dl>
    </article>
  );
}
