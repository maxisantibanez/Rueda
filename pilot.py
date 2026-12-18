import argparse
import logging
import math
import random
import re
import sqlite3
import time
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import requests
import yfinance as yf

import dividendera
from turso import ensure_price_columns

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
PILOT = ("CHILE.SN", "COPEC.SN", "FALABELLA.SN", "SQM-B.SN")
FIELDS = {
    "quarterly_income_stmt": ("Total Revenue", "Operating Revenue", "Net Income",
                              "Net Income Common Stockholders", "EBITDA", "Normalized EBITDA",
                              "Operating Income", "Depreciation And Amortization In Income Statement",
                              "EBIT", "Reconciled Depreciation", "Basic EPS", "Diluted EPS"),
    "quarterly_balance_sheet": ("Stockholders Equity", "Common Stock Equity", "Total Debt",
                                "Cash And Cash Equivalents", "Ordinary Shares Number", "Share Issued",
                                "Total Assets"),
    "quarterly_cashflow": ("Free Cash Flow", "Operating Cash Flow", "Capital Expenditure",
                           "Depreciation And Amortization"),
}


def retry(label, fetch):
    for attempt in range(3):
        try:
            value = fetch()
            if value is None or getattr(value, "empty", False) or (isinstance(value, dict) and not value):
                raise ValueError("respuesta vacia")
            return value
        except Exception as exc:
            logging.warning("%s intento %d/3: %s", label, attempt + 1, exc)
            if attempt < 2:
                time.sleep(2 ** (attempt + 1))


def dollar(today):
    def latest(rows, source):
        best = None
        for label, value in rows:
            if isinstance(value, (bool, np.bool_)):
                continue
            try:
                # Daily labels are not instants: converting midnight can change the day.
                text = str(label.date() if isinstance(label, datetime) else label)
                # fromisoformat normalizes invalid offset minutes such as +03:60.
                if not re.fullmatch(
                    r"\d{4}-\d{2}-\d{2}"
                    r"(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?"
                    r"(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d))?", text
                ):
                    continue
                day = datetime.fromisoformat(text).date()
                rate = float(value)
            except (ValueError, TypeError, OverflowError):
                continue
            if math.isfinite(rate) and rate > 0 and 0 <= (today - day).days <= 7:
                if best is None or day > best[0]:
                    best = day, rate
        if best is None:
            raise ValueError(f"Sin FX válido en {source}")
        return best[1], best[0].isoformat(), source

    try:
        response = requests.get("https://mindicador.cl/api/dolar", timeout=15)
        response.raise_for_status()
        rows = response.json()["serie"]
        return latest(((r.get("fecha"), r.get("valor")) for r in rows if isinstance(r, dict)), "mindicador.cl")
    except Exception as exc:
        logging.warning("Dolar observado: %s; usando CLP=X", exc)

    def fallback():
        series = yf.Ticker("CLP=X").history(period="1mo", auto_adjust=False)["Close"]
        return latest(series.items(), "CLP=X")

    result = retry("CLP=X", fallback)
    time.sleep(2)
    return result or (None, None, None)


def normalize(field, raw, currency, rate):
    if field in ("Ordinary Shares Number", "Share Issued"):
        return "shares", None
    if currency == "CLP":
        return currency, raw
    if currency != "USD":
        raise ValueError(currency)
    return currency, float(Decimal(str(raw)) * Decimal(str(rate))) if rate else None


def market_history(history):
    amounts, events = {}, []
    if history is not None and "Volume" in history:
        amounts = {day.date(): float(close * volume)
                   for day, close, volume in history[["Close", "Volume"]].itertuples(name=None)
                   if math.isfinite(close) and close > 0 and math.isfinite(volume) and volume >= 0}
    if history is not None and "Dividends" in history:
        # Yahoo dates are ex-dates. The event currency is not necessarily the quote currency.
        events = [{"ex_date": day.date().isoformat(), "amount": float(v)}
                  for day, v in history["Dividends"].sort_index(ascending=False).items()
                  if math.isfinite(v) and v > 0]
    return amounts, events


def capture(db, symbol, stamp, rate, history_period="1mo"):
    bank, expected = db.execute("SELECT es_banco,expected_currency FROM companies WHERE ticker=?",
                                (symbol,)).fetchone()
    info = retry(symbol + " info", lambda: yf.Ticker(symbol).info) or {}
    currency = info.get("financialCurrency")
    logging.info("%s info.keys=%s", symbol, sorted(info))
    logging.info("%s currency=%s financialCurrency=%s sharesOutstanding=%s", symbol,
                 info.get("currency"), currency, info.get("sharesOutstanding"))
    if info.get("currency") != "CLP":
        raise ValueError("Cotizacion CLP no verificada")
    history = retry(symbol + " history", lambda: yf.Ticker(symbol).history(
        period=history_period, auto_adjust=False, actions=True))
    if history is not None:
        # A manual refresh can include today's partial candle; this is a closing-price screener.
        local = datetime.fromisoformat(stamp).astimezone(ZoneInfo("America/Santiago"))
        cutoff = local.date() - timedelta(days=1) if local.hour < 17 else local.date()
        history = history[history.index.date <= cutoff]
        history = history[history["Close"].gt(0) & history["Close"].map(math.isfinite)]
        closes = history["Close"]
        rows = history.reindex(columns=["Close", "Volume", "Stock Splits"])
        with db:
            db.executemany("""INSERT INTO prices(ticker,day,close_clp,captured,volume,split)
                VALUES (?,?,?,?,?,?) ON CONFLICT(ticker,day) DO UPDATE SET
                close_clp=excluded.close_clp,captured=excluded.captured,
                volume=excluded.volume,split=excluded.split""",
                [(symbol, d.date().isoformat(), float(v), stamp,
                  int(volume) if math.isfinite(volume) and volume >= 0 else None,
                  float(split) if math.isfinite(split) else None)
                 for d, v, volume, split in rows.itertuples(name=None)])
        if not closes.empty:
            logging.info("%s history=%s %s cierre=%s CLP", symbol, list(history),
                         closes.index[-1].date(), closes.iloc[-1])
    if currency != expected or currency not in ("CLP", "USD"):
        raise ValueError(f"Moneda esperada {expected}, recibida {currency}")
    if not info.get("sharesOutstanding") or (currency == "USD" and not rate):
        logging.warning("%s faltan acciones o tipo de cambio", symbol)
    with db:
        db.execute("INSERT INTO snapshots VALUES (?,?,?,?)",
                   (symbol, stamp, currency, info.get("sharesOutstanding")))
        for statement, fields in FIELDS.items():
            frame = retry(f"{symbol} {statement}", lambda: getattr(yf.Ticker(symbol), statement))
            if frame is None:
                continue
            frame = frame.sort_index(axis=1, ascending=False)
            logging.info("%s %s periodos=%s campos=%s", symbol, statement,
                         [str(d.date()) for d in frame], list(frame.index))
            for field in fields:
                if bank and field in ("EBIT", "EBITDA", "Normalized EBITDA", "Total Debt", "Free Cash Flow"):
                    continue
                if field not in frame.index or frame.loc[field].dropna().empty:
                    logging.warning("%s %s sin %s", symbol, statement, field)
                    continue
                series = frame.loc[field].dropna()
                for period, raw in series.items():
                    unit, clp = normalize(field, raw, currency, rate)
                    db.execute("INSERT INTO facts VALUES (?,?,?,?,?,?,?,?)",
                               (symbol, stamp, period.date().isoformat(), statement, field, raw, unit, clp))
                    if period == series.index[0]:
                        logging.info("%s %s %s n=%s %s %s -> CLP %s", symbol, period.date(), field,
                                     len(series), raw, unit, clp)
                if len(series) < 4 or series.index[0] != frame.columns[0]:
                    logging.warning("%s cobertura parcial: %s", symbol, field)
    return market_history(history)


def audit(db, stamp):
    for symbol in PILOT:
        rows = db.execute("""
            SELECT field,period,raw,unit,clp,fx,shares,es_banco
            FROM facts JOIN runs USING(captured) JOIN snapshots USING(ticker,captured)
            JOIN companies USING(ticker) WHERE ticker=? AND captured=?
            ORDER BY period DESC""", (symbol, stamp)).fetchall()
        latest = {}
        for field, period, raw, unit, clp, fx, shares, bank in rows:
            latest.setdefault(field, (period, raw))
            if unit == "shares":
                if clp is not None:
                    raise ValueError(f"{symbol}: acciones convertidas a CLP")
                continue
            if clp is None:
                logging.warning("%s sin conversion %s %s", symbol, field, period)
            elif not math.isclose(clp, raw * (fx if unit == "USD" else 1), rel_tol=1e-12):
                raise ValueError(f"{symbol}: conversion incorrecta {field} {period}")
        if not rows:
            logging.warning("%s sin estados financieros", symbol)
            continue
        logging.info("%s verificadas %d observaciones", symbol, len(rows))
        ordinary = latest.get("Ordinary Shares Number", (None, None))[1]
        if ordinary and shares and ordinary != shares:
            logging.warning("%s revisar series: sharesOutstanding=%s balance=%s", symbol, shares, ordinary)
        required = ["Net Income", "Stockholders Equity"]
        if not bank:
            required.append("Free Cash Flow")
        for field in required:
            day = latest.get(field, (None, None))[0]
            if day != rows[0][1]:
                logging.warning("%s %s desfasado: %s vs %s", symbol, field, day, rows[0][1])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--refresh-dividends", action="store_true")
    args = parser.parse_args()
    DATA.mkdir(exist_ok=True)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s",
                        handlers=[logging.StreamHandler(), logging.FileHandler(DATA / "pilot.log", encoding="utf8")])
    now = datetime.now(timezone.utc)
    today = now.astimezone(ZoneInfo("America/Santiago")).date()
    stamp = now.isoformat()
    fx = dollar(today)
    if fx[0] is None:
        raise RuntimeError("Sin FX válido. No se inicia la captura.")
    with closing(sqlite3.connect(DATA / "bolsa_santiago.db")) as db:
        db.executescript((ROOT / "schema.sql").read_text(encoding="utf8"))
        ensure_price_columns(db)
        logging.info("%s CLP/USD=%s fecha=%s fuente=%s", stamp, *fx)
        with db:
            db.execute("INSERT INTO runs VALUES (?,?,?,?)", (stamp, *fx))
        for i, symbol in enumerate(PILOT):
            if i:
                time.sleep(random.uniform(1.5, 2))
            try:
                capture(db, symbol, stamp, fx[0])
            except Exception:
                logging.exception("%s captura incompleta", symbol)
            if not dividendera.update(db, symbol, symbol.removesuffix(".SN"),
                                      now, today.isoformat(), args.refresh_dividends):
                logging.warning("%s dividendos incompletos o vencidos", symbol)
        audit(db, stamp)


if __name__ == "__main__":
    main()
