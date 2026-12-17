import type { Num } from "./market";

// Static reference, not a live index feed. Update both sets and the displayed date together.
export const indexDate = "01 sep 2026";
export const indexSource =
  "https://www.msci.com/downloads/documents/index/resources/proforma-index-constituents.pdf";
export const ipsa = new Set([
  "AGUAS-A",
  "CHILE",
  "BCI",
  "ITAUCL",
  "BSANTANDER",
  "CAP",
  "CENCOSUD",
  "CENCOMALLS",
  "CCU",
  "VAPORES",
  "COLBUN",
  "CONCHATORO",
  "ANDINA-B",
  "CMPC",
  "COPEC",
  "ENELAM",
  "ENELCHILE",
  "ECL",
  "ENTEL",
  "FALABELLA",
  "IAM",
  "ILC",
  "LTM",
  "PAMPA",
  "PARAUCO",
  "MALLPLAZA",
  "QUINENCO",
  "RIPLEY",
  "SALFACORP",
  "SMU",
  "SQM-B",
]);
export const igpa = new Set([
  ...ipsa,
  "AAISA",
  "ANTARCHILE",
  "BESALCO",
  "BICE",
  "LAS-CONDES",
  "EMBONOR-B",
  "EISA",
  "HITES",
  "LIPIGAS",
  "ENELGXCH",
  "FORUS",
  "INGEVEC",
  "INVERCAP",
  "NTGCLGAS",
  "NUAM",
  "PAZ",
  "PUCOBRE",
  "SOCOVESA",
  "SONDA",
]);

export const liquidityBands = [
  { min: 1000, label: "Muy alta" },
  { min: 100, label: "Alta" },
  { min: 20, label: "Media" },
  { min: 5, label: "Baja" },
  { min: 0, label: "Muy baja" },
];
export function liquidityBand(amount?: number) {
  return amount == null ? "Sin datos" : liquidityBands.find((b) => amount >= b.min)?.label;
}

export function sizeBand(cap: Num) {
  if (cap == null) return "Sin datos";
  return cap < 100_000 ? "Pequeña" : cap < 1_000_000 ? "Mediana" : "Grande";
}
