"""Bounded, retryable transfers between SQLite and the Turso HTTP pipeline."""
import json
import os
import sqlite3
from pathlib import Path
from urllib.parse import urlsplit

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

SCHEMA = Path(__file__).with_name("schema.sql")
# Parent keys first. Readers only see the new run after the last write.
TABLES = ("companies", "runs", "snapshots", "facts", "prices", "dividend_cache",
          "dividends", "yields", "metrics", "notes", "published")


def ensure_price_columns(db):
    existing = {row[1] for row in db.execute("PRAGMA table_info(prices)")}
    for name, kind in (("volume", "INTEGER"), ("split", "REAL")):
        if name not in existing:
            db.execute(f"ALTER TABLE prices ADD COLUMN {name} {kind}")


class Turso:
    def __init__(self, url, token):
        parsed = urlsplit(url)
        if parsed.scheme not in ("libsql", "https") or not parsed.hostname or parsed.username:
            raise ValueError("TURSO_DATABASE_URL debe ser libsql://host o https://host")
        self.endpoint = f"https://{parsed.netloc}/v2/pipeline"
        self.http = requests.Session()
        self.http.headers["Authorization"] = f"Bearer {token}"
        self.http.mount("https://", HTTPAdapter(max_retries=Retry(
            total=3, backoff_factor=1, status_forcelist=(429, 502, 503, 504), allowed_methods={"POST"})))

    @classmethod
    def configured(cls, required=False):
        url, token = os.getenv("TURSO_DATABASE_URL"), os.getenv("TURSO_AUTH_TOKEN")
        if url and token:
            return cls(url, token)
        if required or url or token:
            raise RuntimeError("Se requieren TURSO_DATABASE_URL y TURSO_AUTH_TOKEN juntas.")
        return None

    def execute(self, sql, args=()):
        stmt = {"sql": sql, "args": [{"type": "text", "value": v} for v in args]}
        response = self.http.post(self.endpoint, json={"requests": [
            {"type": "execute", "stmt": stmt}, {"type": "close"}]}, timeout=(10, 60))
        response.raise_for_status()
        result = response.json()["results"][0]
        if result["type"] != "ok":
            raise RuntimeError(f"Turso: {result['error']['message']}")
        raw = result["response"]["result"]
        return [tuple(int(c["value"]) if c["type"] == "integer" else c.get("value")
                      for c in row) for row in raw["rows"]]

    def initialize(self):
        sql = ""
        for line in SCHEMA.read_text(encoding="utf8").splitlines(True):
            sql += line
            if sqlite3.complete_statement(sql):
                self.execute(sql)
                sql = ""
        ensure_price_columns(self)


def columns(db, table):
    # table_info omits generated columns (elegible_ranking and score_total).
    return [r[1] for r in db.execute(f"PRAGMA table_info({table})")]


def restore_history(remote, db):
    """Only restore prior facts and weekly caches needed by the existing engine."""
    filters = {
        "companies": "", "runs": "",
        "snapshots": "WHERE captured IN (SELECT max(captured) FROM facts GROUP BY ticker,period,field)",
        "facts": """WHERE (ticker,period,field,captured) IN (
            SELECT ticker,period,field,max(captured) FROM facts
            WHERE period>=date('now','-30 months') GROUP BY ticker,period,field)""",
    }
    for name in ("dividend_cache", "dividends", "yields"):
        filters[name] = "WHERE (ticker,fetched) IN (SELECT ticker,max(fetched) FROM dividend_cache GROUP BY ticker)"
    with db:
        for table, condition in filters.items():
            names = columns(db, table)
            offset = 0
            while True:
                rows = remote.execute(f"SELECT {','.join(names)} FROM {table} {condition} "
                                      f"ORDER BY rowid LIMIT 1000 OFFSET {offset}")
                db.executemany(f"INSERT OR REPLACE INTO {table} VALUES ({','.join('?' for _ in names)})", rows)
                if len(rows) < 1000:
                    break
                offset += len(rows)


def upload(remote, db, stamp=None):
    """With no stamp migrate all local history. Never replace existing notes."""
    for table in TABLES:
        if table == "notes" and stamp:
            continue
        names = columns(db, table)
        field = "fetched" if "fetched" in names else "captured"
        restricted = stamp and field in names
        where = f" WHERE {field}=?" if restricted else ""
        rows = db.execute(f"SELECT {','.join(names)} FROM {table}{where}", (stamp,) if restricted else ())
        conflict = "DO NOTHING"
        if table == "prices":
            # Older SQLite exports lack volume and splits. Never erase those on import.
            fields = [k for k in ("close_clp", "volume", "split") if k in names]
            changes = ",".join(f"{k}=excluded.{k}" for k in fields)
            different = " OR ".join(f"prices.{k} IS NOT excluded.{k}" for k in fields)
            conflict = (f"DO UPDATE SET {changes},captured=excluded.captured "
                        f"WHERE excluded.captured>prices.captured AND ({different})")
        elif table == "companies" and stamp:
            conflict = "DO UPDATE SET " + ",".join(f"{k}=excluded.{k}" for k in names[1:])
        # One JSON parameter per chunk, independent of libSQL's placeholder limit.
        fields = ",".join(f"json_extract(value,'$[{i}]')" for i in range(len(names)))
        sql = (f"INSERT INTO {table} ({','.join(names)}) SELECT {fields} FROM json_each(?) "
               f"WHERE true ON CONFLICT {conflict}")
        count = 0
        # A single Markdown note can contain 100,000 characters.
        batch_size = {"notes": 1, "metrics": 20}.get(table, 500)
        while batch := rows.fetchmany(batch_size):
            remote.execute(sql, [json.dumps(batch, allow_nan=False, ensure_ascii=False)])
            count += len(batch)
        print(f"Turso: {table} · {count} filas procesadas", flush=True)
