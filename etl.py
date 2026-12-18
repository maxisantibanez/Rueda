import argparse
import csv
import json
import logging
import math
import random
import sqlite3
import time
from collections import Counter
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import dividendera
from financial import apply_score, calculate, ratio
from pilot import DATA, ROOT, capture, dollar
from turso import Turso, ensure_price_columns, restore_history, upload

EXTRA_COLUMNS = {
    "roe_method": "TEXT", "data_alerts": "TEXT", "financial_alerts": "TEXT",
    "industry_tag": "TEXT", "score_valoracion": "REAL", "score_calidad": "REAL",
    "score_solidez_crecimiento": "REAL", "cobertura_score_pct": "INTEGER",
    "score_total": "REAL GENERATED ALWAYS AS (score) VIRTUAL",
}
MARKET_REFERENCES = ("CHILE.SN", "COPEC.SN", "FALABELLA.SN", "SQM-B.SN")
STAKES_CHECKED = date(2026, 12, 17)
STAKES = {
    "ALMENDRAL.SN": {
        "ticker": "ENTEL.SN", "ownership_date": "2026-06-30", "ownership_pct": 54.86,
        "held_shares": 165_674_102,
        "source": "https://informacioncorporativa.entel.cl/inversionistas/informacion-bursatil",
    },
    "ANTARCHILE.SN": {
        "ticker": "COPEC.SN", "ownership_date": "2026-09-30", "ownership_pct": 60.82,
        "source": "https://www.empresascopec.cl/wp-content/uploads/2026/11/Estados_financieros_PDF90690000_202609.pdf",
    },
}


def migrate(db):
    db.executescript((ROOT / "schema.sql").read_text(encoding="utf8"))
    ensure_price_columns(db)
    columns = {r[1] for r in db.execute("PRAGMA table_xinfo(metrics)")}
    with db:
        for name, kind in EXTRA_COLUMNS.items():
            if name not in columns:
                db.execute(f"ALTER TABLE metrics ADD COLUMN {name} {kind}")


def dividends(db, m, today, warnings):
    ticker, stamp = m["ticker"], m["captured"]
    fetched = db.execute("SELECT max(fetched) FROM dividend_cache WHERE ticker=? AND fetched<=?",
                         (ticker, stamp)).fetchone()[0]
    m.update(dividend_capture=fetched, dividend_yield_ttm_pct=None)
    if not fetched:
        warnings.append("SIN_DIVIDENDERA")
        return
    year = db.execute("SELECT pct FROM yields WHERE ticker=? AND fetched=? AND year=?",
                      (ticker, fetched, today.year)).fetchone()
    m["calendar_yield"] = year[0] if year else None
    if not year:
        warnings.append("SIN_YIELD_CALENDARIO")
    if datetime.fromisoformat(stamp) - datetime.fromisoformat(fetched) >= timedelta(days=7):
        warnings.append("DIVIDENDOS_VENCIDOS")
        return
    amount, unknown = db.execute("""
        SELECT coalesce(sum(amount),0),count(*) FILTER(WHERE symbol NOT IN ('$','CLP'))
        FROM dividends WHERE ticker=? AND fetched=? AND payment>? AND payment<=?""",
        (ticker, fetched, (today - timedelta(days=365)).isoformat(), today.isoformat())).fetchone()
    if unknown:
        warnings.append("MONEDA_DIVIDENDO_NO_CLP")
        return
    m["dividend_sum"] = amount
    m["dividend_yield_ttm_pct"] = ratio(amount, m["price"], 100)


def closing_price(db, ticker, stamp, today):
    # Read back to the last trade, keeping the provider's latest bar separate.
    bar = day = price = None
    streak = 0
    unknown = False
    counting = True
    for d, close, volume in db.execute(
            "SELECT day,close_clp,volume FROM prices WHERE ticker=? AND captured=? AND day<=? "
            "ORDER BY day DESC", (ticker, stamp, today.isoformat())):
        bar = bar or d
        if volume is not None and volume > 0 and math.isfinite(close) and close > 0:
            day, price = d, close
            break
        if volume is None:
            unknown = True
        if volume != 0:
            counting = False
        elif counting:
            streak += 1
    warning = "VOLUMEN_DESCONOCIDO" if unknown else None
    if not unknown and day and streak >= 3:
        warning = "PRECIO_SIN_VOLUMEN_RECIENTE"
    return day, price, {"bar_date": bar, "zero_volume_streak": streak, "warning": warning}


def process(db, company, stamp, today, errors):
    ticker = company["ticker"]
    warnings = []
    m = dict(ticker=ticker, captured=stamp)
    if ticker in ("RIPLEY.SN", "FALABELLA.SN"):
        m["industry_tag"] = "Retail + Banco"
    elif ticker in ("CENCOMALLS.SN", "MALLPLAZA.SN", "PARAUCO.SN"):
        m["industry_tag"] = "Inmobiliaria / Revalorización"
    m["price_date"], m["price"], observation = closing_price(db, ticker, stamp, today)
    snap = db.execute("SELECT shares,currency FROM snapshots WHERE ticker=? AND captured=?",
                      (ticker, stamp)).fetchone()
    m["yahoo_shares"] = snap[0] if snap else None
    if not snap:
        errors.append("SIN_SNAPSHOT")
    dates, facts = {}, {}
    # Fill older quarters from prior snapshots using this run's FX only.
    for period, statement, field, value, captured in db.execute("""
        SELECT f.period,f.statement,f.field,
               CASE f.unit WHEN 'USD' THEN f.raw*r.fx ELSE f.raw END, f.captured
        FROM facts f JOIN runs r ON r.captured=?
        WHERE f.ticker=? AND f.captured<=? AND (f.unit=? OR f.unit='shares')
        ORDER BY f.captured DESC""", (stamp, ticker, stamp, company["expected_currency"])):
        if captured == stamp:
            dates[statement] = max(dates.get(statement, ""), period)
        elif not dates.get(statement) or period >= dates[statement]:
            continue
        facts.setdefault(period, {}).setdefault(field, value)
    dividends(db, m, today, warnings)
    calculate(m, facts, dates, today, int(company["es_banco"]), int(company["es_holding"]),
              company["acciones_totales_override"], errors, warnings)
    m["sources"]["price_observation"] = observation
    return m


def market_sessions(turnovers, today):
    # Two actively traded references prevent one stale series or holiday from setting the calendar.
    counts = Counter(day for ticker in MARKET_REFERENCES for day, amount in turnovers.get(ticker, {}).items()
                     if day <= today and amount > 0)
    return sorted(day for day, count in counts.items() if count >= 2)[-90:]


def liquidity(amounts, sessions, today):
    last = max((day for day, amount in amounts.items() if amount > 0 and day <= today), default=None)
    result = {"last_trade": last.isoformat() if last else None,
              "days_since_trade": (today - last).days if last else None,
              "as_of": sessions[-1].isoformat() if sessions else None}
    for window in (30, 90):
        days = sessions[-window:]
        # A missing quote is unknown, unlike a reported zero-volume session.
        if len(days) != window or not all(day in amounts for day in days):
            continue
        result[f"turnover_{window}_mm"] = sum(amounts[day] for day in days) / window / 1_000_000
        if window == 90:
            result["presence_90_pct"] = 100 * sum(amounts[day] > 0 for day in days) / window
    return result


def add_stakes(db, results, turnovers, today):
    # Gross exposure only: consolidated debt includes the subsidiary, not just the parent.
    metrics = {m["ticker"]: m for m in results}
    for parent, stake in STAKES.items():
        child = stake["ticker"]
        holding, asset = metrics.get(parent), metrics.get(child)
        if not holding or not asset or holding["captured"] != asset["captured"]:
            continue
        if today < STAKES_CHECKED or (today - date.fromisoformat(stake["ownership_date"])).days > 365:
            continue
        if any(not m.get("shares") or m["status"] == "REVISAR" for m in (holding, asset)):
            continue
        left, right = turnovers.get(parent, {}), turnovers.get(child, {})
        common = max((d for d in left.keys() & right.keys()
                      if left[d] > 0 and right[d] > 0 and d <= today), default=None)
        if not common or (today - common).days > 7:
            continue
        prices = dict(db.execute("""SELECT ticker,close_clp FROM prices
            WHERE ticker IN (?,?) AND captured=? AND day=?""",
            (parent, child, holding["captured"], common.isoformat())))
        if len(prices) != 2:
            continue
        shares = stake.get("held_shares", asset["shares"] * stake["ownership_pct"] / 100)
        gross = prices[child] * shares / holding["shares"]
        holding["sources"]["stake"] = {
            **stake, "price_date": common.isoformat(), "parent_price": prices[parent],
            "asset_price": prices[child], "asset_shares": asset["shares"],
            "gross_per_share": gross, "discount_pct": 100 * (1 - prices[parent] / gross),
        }


def save(db, result):
    values = [json.dumps(v, ensure_ascii=False, allow_nan=False) if isinstance(v, (list, dict))
              else v for v in result.values()]
    with db:
        db.execute(f"INSERT INTO metrics ({','.join(result)}) VALUES ({','.join('?' for _ in values)})",
                   values)


def report(db, stamp):
    lines = [stamp]
    for status in ("VERIFICADO", "PARCIAL", "REVISAR"):
        rows = db.execute("SELECT ticker,alerts FROM metrics WHERE captured=? AND status=? ORDER BY ticker",
                          (stamp, status)).fetchall()
        lines.append(f"{status}: {len(rows)}")
        for ticker, alerts in rows:
            lines.append(f"  {ticker}: {', '.join(json.loads(alerts)) or '-'}")
    lines.append("Top 10 | CLP | porcentajes en puntos porcentuales")
    lines.append("Ticker           Precio       P/U       P/B      ROE%    Yield%   Margen%     Score  Estado")
    for ticker, *numbers, status in db.execute("""
            SELECT ticker,price,pe,pb,roe,dividend_yield_ttm_pct,margin,score,status
            FROM metrics WHERE captured=? AND elegible_ranking=1 AND score IS NOT NULL
            ORDER BY score DESC,ticker LIMIT 10""", (stamp,)):
        text = "".join(f"{n:10.2f}" if n is not None else f"{'-':>10}" for n in numbers)
        lines.append(f"{ticker:<13}{text}  {status}")
    output = "\n".join(lines)
    print(output)
    (DATA / "ranking.txt").write_text(output, encoding="utf8")


def rescore_turso(remote):
    """Use the remote publication's own inputs, never an older local snapshot."""
    fields = ("captured", "ticker", "status", "industry_tag", "pe", "pb", "ev_ebitda", "margin",
              "roe", "dividend_yield_ttm_pct", "fcf_yield", "equity", "assets", "leverage",
              "net_debt", "ebitda_ttm", "income_yoy", "revenue_yoy", "financial_alerts",
              "alerts", "data_alerts", "sources")
    rows = remote.execute(f"""SELECT {','.join('m.' + k for k in fields)}, c.es_banco
        FROM metrics m JOIN companies c USING(ticker)
        WHERE m.captured=(SELECT max(captured) FROM published) AND m.score_parts IS NOT NULL""")
    if not rows:
        raise RuntimeError("Turso no tiene una publicación con métricas para recalcular.")
    outputs = ("status", "alerts", "data_alerts", "sources", "score_parts", "score", "score_valoracion",
               "score_calidad", "score_solidez_crecimiento", "cobertura_score_pct")
    changes = []
    for *values, bank in rows:
        m = dict(zip(fields, values))
        for key in ("alerts", "data_alerts", "financial_alerts", "sources"):
            m[key] = json.loads(m[key] or ("{}" if key == "sources" else "[]"))
        apply_score(m, bank)
        changes.append({key: m[key] for key in ("ticker", *outputs)})
    stamp = rows[0][0]
    # One atomic statement, guarded against a concurrent ETL publishing a newer run.
    updates = ",".join(f"{k}=json_extract(j.value,'$.{k}')" for k in outputs)
    updated = remote.execute(f"""UPDATE metrics SET {updates} FROM json_each(?) AS j
        WHERE metrics.ticker=json_extract(j.value,'$.ticker') AND metrics.captured=?
        AND metrics.captured=(SELECT max(captured) FROM published) RETURNING ticker""",
                             [json.dumps(changes, allow_nan=False, ensure_ascii=False), stamp])
    if len(updated) != len(rows):
        raise RuntimeError("La publicación cambió durante el recálculo. Verifica la última corrida.")
    print(f"Turso: {stamp}, {len(updated)} scores recalculados.")


def run(db, force=False, recalculate=False, remote=None):
    with (ROOT / "catalog.csv").open(encoding="utf8", newline="") as file:
        companies = list(csv.DictReader(file))
    for c in companies:
        override = c["acciones_totales_override"]
        c["acciones_totales_override"] = int(override) if override else None
        if override and int(override) <= 0:
            raise ValueError(c["ticker"])
    if recalculate:
        migrate(db)
        stamp = db.execute("SELECT max(captured) FROM published").fetchone()[0]
        if not stamp:
            raise RuntimeError("No hay una corrida publicada para recalcular.")
        today = datetime.fromisoformat(stamp).astimezone(ZoneInfo("America/Santiago")).date()
        with db:
            # A publication predating a catalog expansion has no inputs for the new tickers.
            for company in companies:
                key = (stamp, company["ticker"])
                row = db.execute("SELECT sources,alerts FROM metrics WHERE captured=? AND ticker=?", key).fetchone()
                if not row:
                    continue
                errors = [s for s in json.loads(row[1]) if s.startswith("CAPTURA:")]
                result = process(db, company, stamp, today, errors)
                previous = json.loads(row[0] or "{}")
                for field in ("retry", "liquidity", "yahoo_ex_dividends", "stake"):
                    if field in previous:
                        result["sources"][field] = previous[field]
                result.setdefault("score", None)
                fields = [k for k in result if k not in ("captured", "ticker")]
                updates = ",".join(f"{k}=?" for k in fields)
                values = [json.dumps(result[k], ensure_ascii=False, allow_nan=False)
                          if isinstance(result[k], (dict, list)) else result[k] for k in fields]
                db.execute(f"UPDATE metrics SET {updates} WHERE captured=? AND ticker=?", (*values, *key))
            db.execute("INSERT OR IGNORE INTO published VALUES (?)", (stamp,))
        report(db, stamp)
        return
    now = datetime.now(timezone.utc)
    stamp = now.isoformat()
    today = now.astimezone(ZoneInfo("America/Santiago")).date()
    fx = dollar(today)
    if fx[0] is None:
        raise RuntimeError("Sin FX válido. Se conserva la publicación anterior.")
    migrate(db)
    if remote:
        remote.initialize()
        restore_history(remote, db)
    print(stamp, fx, flush=True)
    with db:
        db.executemany("""INSERT INTO companies VALUES
            (:ticker,:nemo,:sector,:es_banco,:es_holding,:expected_currency)
            ON CONFLICT(ticker) DO UPDATE SET nemo=excluded.nemo,sector=excluded.sector,
            es_banco=excluded.es_banco,es_holding=excluded.es_holding,
            expected_currency=excluded.expected_currency""", companies)
        db.execute("INSERT INTO runs VALUES (?,?,?,?)", (stamp, *fx))
    turnovers, results = {}, []
    for i, company in enumerate(companies):
        if i:
            time.sleep(random.uniform(1.5, 2))
        ticker = company["ticker"]
        errors = []
        events = []
        try:
            turnovers[ticker], events = capture(db, ticker, stamp, fx[0], "5y")
        except Exception as exc:
            logging.exception("%s captura", ticker)
            errors.append(f"CAPTURA: {exc}")
        try:
            dividendera.update(db, ticker, company["nemo"], now, today.isoformat(), force)
            result = process(db, company, stamp, today, errors)
            if not result["dividend_capture"] and events:
                result["sources"]["yahoo_ex_dividends"] = events
        except Exception as exc:
            logging.exception("%s proceso", ticker)
            result = dict(ticker=ticker, captured=stamp, status="REVISAR", alerts=errors + [str(exc)])
        results.append(result)
        print(i + 1, ticker, result["status"], result["alerts"], flush=True)
    sessions = market_sessions(turnovers, today)
    add_stakes(db, results, turnovers, today)
    for result in results:
        amounts = turnovers.get(result["ticker"])
        if amounts:
            result.setdefault("sources", {})["liquidity"] = liquidity(amounts, sessions, today)
        save(db, result)
    if not db.execute("SELECT 1 FROM metrics WHERE captured=? AND elegible_ranking=1", (stamp,)).fetchone():
        raise RuntimeError("Sin acciones elegibles. Se conserva la publicación anterior.")
    with db:
        db.execute("INSERT INTO published VALUES (?)", (stamp,))
    report(db, stamp)
    return stamp


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--refresh-dividends", action="store_true")
    mode.add_argument("--report", action="store_true")
    mode.add_argument("--recalculate", action="store_true")
    mode.add_argument("--recalculate-turso", action="store_true",
                      help="Recalcula solo los scores de la última publicación de Turso, sin descargas.")
    args = parser.parse_args()
    if args.recalculate_turso:
        rescore_turso(Turso.configured(required=True))
        raise SystemExit
    DATA.mkdir(exist_ok=True)
    logging.basicConfig(filename=DATA / "etl.log", encoding="utf8", level=logging.INFO,
                        format="%(asctime)s %(levelname)s %(message)s")
    remote = None if args.report or args.recalculate else Turso.configured()
    with closing(sqlite3.connect(":memory:" if remote else DATA / "bolsa_santiago.db")) as db:
        if args.report:
            report(db, db.execute("SELECT max(captured) FROM published").fetchone()[0])
        elif remote:
            stamp = run(db, args.refresh_dividends, remote=remote)
            upload(remote, db, stamp)
        else:
            run(db, args.refresh_dividends, args.recalculate)
