import json
import sqlite3
import subprocess
import sys
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from statistics import median
from threading import Lock
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import BackgroundTasks, FastAPI, HTTPException
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent
DATABASE = ROOT / "data" / "bolsa_santiago.db"
app = FastAPI(title="Rueda · Bolsa de Santiago", docs_url=None, redoc_url=None)
lock = Lock()
job = {"state": "idle", "message": ""}


class Note(BaseModel):
    body: str = Field(max_length=100000)
    tracking: Literal["Sin revisar", "En estudio", "Watchlist", "Descartada"]


class Update(BaseModel):
    refresh_dividends: bool = False


def connect(write=False):
    if not DATABASE.exists():
        raise HTTPException(503, "Ejecuta el ETL para crear la base local.")
    db = sqlite3.connect(DATABASE.as_uri() + ("?mode=rw" if write else "?mode=ro"), uri=True)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("BEGIN")
    return db


def symbol(ticker):
    return ticker.upper().removesuffix(".SN") + ".SN"


def published(db):
    row = db.execute("""SELECT r.* FROM published p JOIN runs r USING(captured)
                        ORDER BY p.captured DESC LIMIT 1""").fetchone()
    if not row:
        raise HTTPException(503, "No hay una corrida completa publicada.")
    return dict(row)


def stocks(db, stamp, ticker=None):
    query = """
        SELECT m.*, c.sector,c.nemo,c.es_banco,c.es_holding,s.currency,
               coalesce(n.tracking,'Sin revisar') AS tracking
        FROM metrics m JOIN companies c USING(ticker)
        LEFT JOIN snapshots s USING(ticker,captured)
        LEFT JOIN notes n USING(ticker)
        WHERE m.captured=?"""
    if ticker:
        query += " AND m.ticker=?"
    result = []
    today = datetime.now(ZoneInfo("America/Santiago")).date()
    for row in db.execute(query + " ORDER BY score_total DESC,m.ticker", (stamp, ticker) if ticker else (stamp,)):
        item = dict(row)
        for key in ("alerts", "data_alerts", "financial_alerts"):
            item[key] = json.loads(item[key] or "[]")
        if not row["data_alerts"]:
            item["data_alerts"] = item["alerts"]
        for key in ("es_banco", "es_holding", "elegible_ranking"):
            item[key] = bool(item[key])
        item["balance_age_days"] = ((today - datetime.fromisoformat(row["balance_date"]).date()).days
                                    if row["balance_date"] else None)
        sources = json.loads(item.pop("sources") or "{}")
        item["liquidity"] = sources.get("liquidity")
        item["price_observation"] = sources.get("price_observation")
        item["has_ex_dividends"] = bool(sources.get("yahoo_ex_dividends"))
        if ticker:
            item["sources"] = sources
        for key in ("trend", "score_parts"):
            raw = item.pop(key)
            if ticker:
                item[key] = json.loads(raw) if raw else ([] if key == "trend" else {})
        result.append(item)
    return result


@app.get("/api/stocks")
def listing():
    with closing(connect()) as db:
        run = published(db)
        items = stocks(db, run["captured"])
        series = {s["ticker"]: [] for s in items}
        for row in db.execute("""
            SELECT ticker,close_clp FROM (
              SELECT p.ticker,p.day,p.close_clp,
                     row_number() OVER (PARTITION BY p.ticker ORDER BY p.day DESC) AS pos
              FROM prices p JOIN metrics m USING(ticker)
              WHERE m.captured=? AND p.day<=m.price_date AND p.close_clp>0 AND p.close_clp<?
            ) WHERE pos<=30 ORDER BY day""", (run["captured"], float("inf"))):
            series[row["ticker"]].append(row["close_clp"])
        for item in items:
            item["closes"] = series[item["ticker"]]
        return {"run": run, "stocks": items}


@app.get("/api/stocks/{ticker}")
def detail(ticker: str):
    ticker = symbol(ticker)
    with closing(connect()) as db:
        run = published(db)
        rows = stocks(db, run["captured"], ticker)
        if not rows:
            raise HTTPException(404, "Acción no encontrada.")
        item = rows[0]
        item["run"] = run
        item["prices"] = [dict(r) for r in db.execute("""
            SELECT day,close_clp FROM prices WHERE ticker=? AND day BETWEEN date(?,'-5 years') AND ?
              AND close_clp>0 AND close_clp<?
            ORDER BY day""", (ticker, item["price_date"], item["price_date"], float("inf")))]
        item["dividends"] = [dict(r) for r in db.execute("""
            SELECT payment,amount,symbol,description FROM dividends WHERE ticker=? AND fetched=?
            ORDER BY payment DESC""", (ticker, item["dividend_capture"]))]
        fcf = dict(db.execute("""
            SELECT period,clp FROM facts WHERE ticker=? AND captured=? AND field='Free Cash Flow'""",
            (ticker, run["captured"])))
        item["trend"] = [dict(q, fcf=fcf.get(q["date"])) for q in item["trend"][:5]][::-1]
        peers = db.execute("""
            SELECT pe,pb,ps,ev_ebitda,roe,dividend_yield_ttm_pct,leverage
            FROM metrics JOIN companies USING(ticker)
            WHERE captured=? AND sector=? AND elegible_ranking=1""",
            (run["captured"], item["sector"])).fetchall()
        item["sector_count"] = len(peers)
        item["medians"] = {}
        for key in peers[0].keys() if peers else ():
            values = [p[key] for p in peers if p[key] is not None]
            item["medians"][key] = median(values) if values else None
        note = db.execute("SELECT body FROM notes WHERE ticker=?", (ticker,)).fetchone()
        item["body"] = note[0] if note else ""
        return item


@app.put("/api/stocks/{ticker}/notes")
def update_note(ticker: str, note: Note):
    ticker = symbol(ticker)
    with closing(connect(write=True)) as db, db:
        if not db.execute("SELECT 1 FROM companies WHERE ticker=?", (ticker,)).fetchone():
            raise HTTPException(404, "Acción no encontrada.")
        db.execute("""INSERT INTO notes VALUES (?,?,?,?) ON CONFLICT(ticker)
            DO UPDATE SET body=excluded.body,tracking=excluded.tracking,updated=excluded.updated""",
            (ticker, note.body, note.tracking, datetime.now(timezone.utc).isoformat()))
    return note


def refresh(force):
    args = [sys.executable, str(ROOT / "etl.py")]
    if force:
        args.append("--refresh-dividends")
    try:
        with (ROOT / "data" / "manual.log").open("ab") as out:
            subprocess.run(args, cwd=ROOT, stdout=out, stderr=subprocess.STDOUT, check=True)
        with lock:
            job.update(state="done", message="Actualización terminada")
    except (OSError, subprocess.CalledProcessError):
        with lock:
            job.update(state="error", message="Falló la actualización. Revisa data/manual.log.")


@app.post("/api/etl/run", status_code=202)
def start(update: Update, tasks: BackgroundTasks):
    with lock:
        if job["state"] == "running":
            raise HTTPException(409, "Ya hay una actualización en curso.")
        job.update(state="running", message="Actualizando datos")
        tasks.add_task(refresh, update.refresh_dividends)
        return job.copy()


@app.get("/api/etl/status")
def status():
    with lock:
        return job.copy()
