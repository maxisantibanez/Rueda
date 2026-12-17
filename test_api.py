import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient

import api
from etl import migrate


class LocalApiTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(patch.object(api, "DATABASE", Path(tmp.name) / "test.db"))
        self.enterContext(patch.object(api, "job", {"state": "idle", "message": ""}))
        self.client = self.enterContext(TestClient(api.app))
        with closing(sqlite3.connect(api.DATABASE)) as db, db:
            migrate(db)
            db.executemany("INSERT INTO runs(captured) VALUES (?)", [("2026-10-01",), ("2026-11-01",)])
            db.execute("INSERT INTO published VALUES ('2026-10-01')")
            db.execute("""INSERT INTO metrics(captured,ticker,status,alerts,price)
                VALUES ('2026-10-01','CHILE.SN','REVISAR','[]',100),
                       ('2026-11-01','CHILE.SN','VERIFICADO','[]',999)""")

    def test_snapshot_and_notes(self):
        item = self.client.get("/api/stocks").json()["stocks"][0]
        self.assertEqual(item["price"], 100)
        self.assertIsNone(item["liquidity"])
        self.assertFalse(item["elegible_ranking"])
        path = "/api/stocks/CHILE/notes"
        for body in ("**tesis**", "revisión"):
            note = {"body": body, "tracking": "En estudio"}
            self.assertEqual(self.client.put(path, json=note).json(), note)
            detail = self.client.get("/api/stocks/CHILE.SN").json()
            self.assertEqual((detail["body"], detail["tracking"]), (body, "En estudio"))
        self.assertEqual(self.client.put(path, json={"body": "", "tracking": "otro"}).status_code, 422)
        self.assertEqual(self.client.get("/api/stocks/INVALID").status_code, 404)

    def test_liquidity_on_both_surfaces(self):
        with closing(sqlite3.connect(api.DATABASE)) as db, db:
            db.execute("UPDATE metrics SET sources=?", ('{"liquidity":{"turnover_30_mm":0}}',))
        item = self.client.get("/api/stocks").json()["stocks"][0]
        self.assertNotIn("sources", item)
        self.assertEqual(item["liquidity"], {"turnover_30_mm": 0})
        self.assertEqual(self.client.get("/api/stocks/CHILE").json()["liquidity"], item["liquidity"])

    def test_ex_dates_are_not_payments(self):
        with closing(sqlite3.connect(api.DATABASE)) as db, db:
            db.execute("UPDATE metrics SET sources=?",
                       ('{"yahoo_ex_dividends":[{"ex_date":"2026-09-30","amount":3.5}]}',))
        listing = self.client.get("/api/stocks").json()["stocks"][0]
        self.assertTrue(listing["has_ex_dividends"])
        self.assertNotIn("sources", listing)
        detail = self.client.get("/api/stocks/CHILE").json()
        self.assertEqual(detail["sources"]["yahoo_ex_dividends"][0]["amount"], 3.5)
        self.assertEqual(detail["dividends"], [])
        self.assertIsNone(detail["dividend_yield_ttm_pct"])

    def test_update(self):
        with patch.object(api, "ROOT", api.DATABASE.parent), patch("api.subprocess.run") as run:
            (api.ROOT / "data").mkdir()
            response = self.client.post("/api/etl/run", json={"refresh_dividends": True})
            self.assertEqual(response.status_code, 202)
            self.assertIn("--refresh-dividends", run.call_args.args[0])
            self.assertEqual(self.client.get("/api/etl/status").json()["state"], "done")
            api.job["state"] = "running"
            self.assertEqual(self.client.post("/api/etl/run", json={}).status_code, 409)
            run.assert_called_once()
