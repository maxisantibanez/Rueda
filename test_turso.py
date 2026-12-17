import os
import sqlite3
import unittest
from contextlib import closing
from datetime import date
from unittest.mock import patch

from turso import SCHEMA, TABLES, Turso, restore_history, upload


class InMemoryDestination:
    """Run the transfer SQL without requiring a cloud database or a token."""
    initialize = Turso.initialize

    def __init__(self, db):
        self.db = db

    def execute(self, sql, args=()):
        return self.db.execute(sql, args).fetchall()


class MigrationTests(unittest.TestCase):
    def database(self):
        return self.enterContext(closing(sqlite3.connect(":memory:")))

    def test_configuration(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertIsNone(Turso.configured())
            with self.assertRaises(RuntimeError):
                Turso.configured(required=True)
            os.environ["TURSO_DATABASE_URL"] = "libsql://example.invalid"
            with self.assertRaises(RuntimeError):
                Turso.configured()
            os.environ["TURSO_AUTH_TOKEN"] = "fixture"
            self.assertEqual(Turso.configured().endpoint, "https://example.invalid/v2/pipeline")

    @patch("builtins.print")
    def test_repeat_import_and_incremental_update(self, _print):
        local = self.database()
        local.executescript(SCHEMA.read_text(encoding="utf8"))
        remote = InMemoryDestination(self.database())
        remote.initialize()
        local.executescript("""
            INSERT INTO runs(captured) VALUES ('a');
            INSERT INTO snapshots VALUES ('CHILE.SN','a','CLP',101017081114);
            INSERT INTO prices(ticker,day,close_clp,captured) VALUES ('CHILE.SN','2026-01-02',150,'a');
            INSERT INTO dividend_cache VALUES ('CHILE.SN','a');
            INSERT INTO dividends VALUES ('CHILE.SN','a',1,NULL,'2026-01-02',1.5,'$','Pago');
            INSERT INTO yields VALUES ('CHILE.SN','a',2026,1);
            INSERT INTO metrics(captured,ticker,status,alerts,score)
                VALUES ('a','CHILE.SN','VERIFICADO','[]',76);
            INSERT INTO notes VALUES ('CHILE.SN','**Tesis**','Watchlist','a');
            INSERT INTO published VALUES ('a');
        """)
        local.execute("INSERT INTO facts VALUES ('CHILE.SN','a',?,'income','Net Income',5,'CLP',5)",
                      (date.today().isoformat(),))
        upload(remote, local)
        remote.initialize()
        upload(remote, local)
        for table in TABLES:
            sql = f"SELECT * FROM {table}"
            self.assertCountEqual(remote.execute(sql), local.execute(sql).fetchall(), table)
        remote.execute("UPDATE notes SET body='Revisión posterior' WHERE ticker='CHILE.SN'")
        upload(remote, local)
        stage = self.database()
        stage.executescript(SCHEMA.read_text(encoding="utf8"))
        restore_history(remote, stage)
        self.assertEqual(stage.execute("SELECT clp FROM facts").fetchone(), (5,))
        self.assertEqual(stage.execute("SELECT amount FROM dividends").fetchone(), (1.5,))
        self.assertIsNone(stage.execute("SELECT 1 FROM notes").fetchone())
        stage.executescript("""
            INSERT INTO runs(captured) VALUES ('b');
            INSERT INTO prices VALUES ('CHILE.SN','2026-01-02',150,'b',2500,0);
            INSERT INTO metrics(captured,ticker,status,alerts) VALUES ('b','CHILE.SN','REVISAR','[]');
            INSERT INTO published VALUES ('b');
        """)
        upload(remote, stage, "b")
        self.assertEqual(remote.execute("SELECT max(captured) FROM published"), [("b",)])
        self.assertEqual(remote.execute("SELECT volume,split FROM prices"), [(2500, 0)])
        self.assertEqual(remote.execute("SELECT body FROM notes"), [("Revisión posterior",)])
        self.assertEqual(remote.execute("PRAGMA foreign_key_check"), [])
