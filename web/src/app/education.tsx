"use client";

import {
  autoUpdate,
  flip,
  FloatingPortal,
  offset,
  safePolygon,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
  useRole,
} from "@floating-ui/react";
import { CircleHelp, X } from "lucide-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";

const glossary = {
  turnover_30_mm: [
    "Liquidez",
    "Monto diario estimado en 30 ruedas.",
    "Más volumen suele facilitar la venta.",
    "Una operación grande puede inflar el promedio.",
    "Sumamos el cierre por el volumen de cada rueda y dividimos por 30, incluidos los ceros almacenados (yfinance guarda 0 también cuando Yahoo omite el dato). En millones de pesos diarios: muy baja bajo 5, baja desde 5, media desde 20, alta desde 100 y muy alta desde 1.000. Revisa también la frecuencia de negociación en la ficha. No modifica el score.",
  ],
  market_cap_mm: [
    "Capitalización bursátil",
    "Cierre por el total de acciones.",
    "Mide el tamaño en millones de pesos.",
    "Una empresa grande también puede ser ilíquida.",
    "Si existen 10 millones de acciones y cada una vale $500, el valor en bolsa es de $5.000 millones. Si hay varias series, el cálculo aproxima el valor total con el precio de la serie consultada.",
  ],
  score_total: [
    "Score",
    "Resume precio, calidad y solidez.",
    "Más puntos invitan a investigar.",
    "Comprueba la cobertura.",
  ],
  score_valoracion: [
    "Valoración",
    "Compara precio y fundamentos.",
    "Más puntos sugieren un precio bajo.",
    "Puede seguir cayendo.",
  ],
  score_calidad: [
    "Calidad",
    "Combina ROE con caja o dividendos.",
    "Más puntos indican mejor rendimiento.",
    "La deuda puede inflar el ROE.",
  ],
  score_solidez_crecimiento: [
    "Solidez y crecimiento",
    "Mide deuda o capital y crecimiento.",
    "Más puntos indican mayor fortaleza.",
    "Un trimestre no marca una tendencia.",
  ],
  cobertura_score_pct: [
    "Cobertura",
    "Es el peso de los datos disponibles.",
    "85% significa que faltan 15 de 100.",
    "No mide la calidad del negocio.",
  ],
  pe: [
    "P/U",
    "Precio por cada peso de utilidad anual.",
    "Menos veces suele ser más barato.",
    "Una ganancia puntual lo reduce.",
    "Si pagas $900 y la empresa gana $100 por acción en un año, el P/U es 9x. No significa que recuperarás tu dinero en nueve años.",
  ],
  pb: [
    "P/B",
    "Precio frente al patrimonio contable.",
    "Bajo 1x pagas menos que el valor libro.",
    "Los activos pueden rendir poco.",
    "Si el patrimonio por acción es $1.000 y pagas $680, el P/B es 0,68x: un descuento del 32%.",
  ],
  roe: [
    "ROE",
    "Ganancia sobre el patrimonio.",
    "Un 12% son $12 por cada $100.",
    "Puede subir por mayor deuda.",
    "Una utilidad anual de $120 sobre $1.000 de patrimonio promedio da un ROE del 12%. Un asterisco indica que se usó el patrimonio de cierre.",
  ],
  margin: [
    "Margen Graham",
    "Compara precio y referencia Graham.",
    "Positivo: cotiza bajo la referencia.",
    "Una tasación puede inflarla.",
    "El número de Graham combina utilidad y patrimonio por acción. Si esa referencia es $1.000 y el precio es $800, el margen es 20%. No es un precio garantizado.",
  ],
  ev_ebitda: [
    "EV/EBITDA",
    "Valor del negocio frente al EBITDA.",
    "Menos veces suele ser más barato.",
    "No descuenta la inversión.",
    "Si la bolsa valora la empresa en $800 millones y debe $200 millones netos, su valor total es $1.000 millones. Con $100 millones de EBITDA anual, cotiza a 10x. El EBITDA mide el resultado antes de intereses, impuestos, depreciación y amortización.",
  ],
  leverage: [
    "DN/EBITDA",
    "Deuda menos caja frente al EBITDA.",
    "Menos veces implica menos carga.",
    "No mide el plazo real de pago.",
    "Con $300 millones de deuda, $50 millones en caja y $100 millones de EBITDA, la deuda neta equivale a 2,5x. Consideramos la carga baja si es menor que 2x, moderada de 2x a 3,5x y exigente sobre 3,5x. No aplica a bancos.",
  ],
  dividend_yield_ttm_pct: [
    "Yield TTM",
    "Dividendos del último año sobre precio.",
    "Un 5% son $50 por cada $1.000.",
    "El próximo pago puede cambiar.",
    "Si una acción de $1.000 pagó $50 en los últimos 365 días, su rendimiento por dividendos fue 5%. El año calendario puede cubrir otro período.",
  ],
  ps: [
    "P/Ventas",
    "Precio por cada peso de ventas.",
    "Menos veces puede ser más barato.",
    "Ventas no son ganancias.",
    "Una empresa valorada en $500 millones con ventas anuales de $1.000 millones cotiza a 0,5x ventas.",
  ],
  fcf_yield: [
    "FCF Yield",
    "Caja libre frente al valor en bolsa.",
    "Más caja por peso suele ser mejor.",
    "Un banco puede distorsionarla.",
    "Si quedan $60 millones tras las inversiones y la empresa vale $1.000 millones en bolsa, el rendimiento de caja libre es 6%.",
  ],
};
export type MetricKey = keyof typeof glossary;

export function Help({ metric, children }: { metric: MetricKey; children?: string }) {
  const [open, setOpen] = useState(false);
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
    whileElementsMounted: autoUpdate,
    placement: "top",
    strategy: "fixed",
    middleware: [offset(8), flip({ padding: 12 }), shift({ padding: 12 })],
  });
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useHover(context, { mouseOnly: true, handleClose: safePolygon(), delay: { open: 160 } }),
    useFocus(context),
    useClick(context),
    useDismiss(context, { ancestorScroll: true }),
    useRole(context, { role: "tooltip" }),
  ]);
  const [name, meaning, reading, caution] = glossary[metric];
  return (
    <>
      <button
        type="button"
        className={children ? "metricLabel" : "metricHelp"}
        ref={refs.setReference}
        {...getReferenceProps()}
        aria-label={`Cómo leer ${children ?? name}`}
      >
        {children ?? <CircleHelp size={14} strokeWidth={1.6} aria-hidden />}
      </button>
      {open && (
        <FloatingPortal>
          <div ref={refs.setFloating} className="metricTip" style={floatingStyles} {...getFloatingProps()}>
            <p>{meaning}</p>
            <p>{reading}</p>
            <p>
              <strong>Cuidado:</strong> {caution}
            </p>
          </div>
        </FloatingPortal>
      )}
    </>
  );
}

export const internalChecks =
  "Sin alertas de datos internas. No es validación externa; revisa precio y riesgos financieros";

const labels = [
  ["Sin alertas internas", internalChecks],
  ["Parcial", "Hay datos secundarios incompletos o ajustes. Comprueba qué se usó en el score."],
  ["Revisar", "Faltan datos esenciales o la cobertura no alcanza el 65%. No participa en el ranking."],
  [
    "Revalorización",
    "En los centros comerciales, una nueva tasación puede aumentar la utilidad sin que entre dinero.",
  ],
  [
    "Retail + Banco",
    "Las tiendas y el banco comparten balance. Para el score se usan dividendos, no el flujo de caja libre.",
  ],
  [
    "Holding",
    "La empresa posee otras empresas. Puede cotizar con descuento permanente frente al valor de sus inversiones.",
  ],
  [
    "Multi-serie",
    "Puede haber más de una serie de acciones o diferencias en el recuento. Revisa cuántas se usaron y a qué precio.",
  ],
];

export function Guide() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [visible, show] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => show(true)}>
        Guía
      </button>
      {visible &&
        createPortal(
          <dialog
            ref={(node) => {
              dialog.current = node;
              if (node && !node.open) node.showModal();
            }}
            onClose={() => show(false)}
            className="guide"
            aria-labelledby="guide-title"
          >
            <div className="guideHead">
              <h2 id="guide-title">¿Cómo leer Rueda?</h2>
              <button className="btn" aria-label="Cerrar guía" onClick={() => dialog.current?.close()}>
                <X size={18} aria-hidden />
              </button>
            </div>
            <div className="guideBody">
              <p>
                El score es un radar para elegir qué investigar, no una recomendación automática de compra.
              </p>
              <ol>
                <li>
                  <strong>Filtra candidatos.</strong> Elige un criterio como dividendos altos y compara
                  acciones del mismo sector.
                </li>
                <li>
                  <strong>Lee las alertas.</strong> Revisa la cobertura y qué explica el resultado. Un dato
                  ausente no es un cero.
                </li>
                <li>
                  <strong>Contrasta las cifras.</strong> Busca el último Análisis Razonado de la empresa en la{" "}
                  <a href="https://www.cmfchile.cl/" target="_blank" rel="noreferrer">
                    Comisión para el Mercado Financiero (CMF)
                  </a>
                  .
                </li>
              </ol>
              <h3>Diccionario práctico</h3>
              <p className="hint">Ejemplos en pesos chilenos. TTM se refiere a los últimos doce meses.</p>
              {Object.entries(glossary).map(
                ([key, [name, , , , example]]) =>
                  example && (
                    <details key={key}>
                      <summary>{key === "margin" ? "Número y margen de Graham" : name}</summary>
                      <p>{example}</p>
                    </details>
                  ),
              )}
              <h3>Estados y alertas</h3>
              <dl>
                {labels.map(([label, text]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
