import sqlite3
import unittest
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

import numpy as np
import pandas as pd
from fastapi.testclient import TestClient

import api
import etl
import pilot


DAY = date(2026, 12, 17)
STAMP = "2026-12-17T14:02:52.420680+00:00"


class ClosingTests(unittest.TestCase):
    def setUp(self):
        self.db = self.enterContext(closing(sqlite3.connect(":memory:")))
        etl.migrate(self.db)
        self.db.execute("INSERT INTO runs VALUES (?,1000,'2026-12-17','test')", (STAMP,))
        self.db.execute("INSERT INTO published VALUES (?)", (STAMP,))
        self.db.commit()

    def process(self, volumes):
        self.db.executemany("INSERT INTO prices VALUES ('CHILE.SN',?,?,?,?,0)",
                            [(f"2026-12-{10+i}", 100+i, STAMP, v) for i, v in enumerate(volumes)])
        company = dict(ticker="CHILE.SN", expected_currency="CLP", es_banco=1,
                       es_holding=0, acciones_totales_override=None)
        return etl.process(self.db, company, STAMP, DAY, [])

    def test_three_zero_bars(self):
        m = self.process([5, 0, 0, 0])
        self.assertEqual((m["price"], m["price_date"]), (100, "2026-12-10"))
        self.assertNotIn("PRECIO_AUSENTE_O_ANTIGUO", m["alerts"])
        self.assertEqual(m["sources"]["price_observation"], {
            "bar_date": "2026-12-13", "zero_volume_streak": 3, "warning": "PRECIO_SIN_VOLUMEN_RECIENTE"})
        self.assertEqual(self.db.execute("SELECT count(*) FROM prices").fetchone()[0], 4)

    def test_unknown_interrupts_streak(self):
        m = self.process([8, 0, 0, None, 0])
        self.assertEqual(m["price"], 100)
        obs = m["sources"]["price_observation"]
        self.assertEqual((obs["zero_volume_streak"], obs["warning"]), (1, "VOLUMEN_DESCONOCIDO"))

    def test_unknown_and_new_streak(self):
        m = self.process([5, None, 0, 0, 0])
        self.assertEqual(m["price"], 100)
        self.assertEqual(m["sources"]["price_observation"], {
            "bar_date": "2026-12-14", "zero_volume_streak": 3, "warning": "VOLUMEN_DESCONOCIDO"})

    def test_known_volume_with_infinite_close(self):
        self.db.executemany("INSERT INTO prices VALUES ('CHILE.SN',?,?,?,?,0)", [
            ("2026-12-10", 100, STAMP, 5), ("2026-12-11", float("inf"), STAMP, 4)])
        day, price, obs = etl.closing_price(self.db, "CHILE.SN", STAMP, DAY)
        self.assertEqual((day, price, obs["warning"]), ("2026-12-10", 100, None))

    def test_capture_filters_nonfinite_closes(self):
        source = Mock(info={"currency": "CLP", "financialCurrency": "CLP", "sharesOutstanding": 10})
        source.history.return_value = pd.DataFrame(
            {"Close": [100, float("nan"), float("-inf"), float("inf")], "Volume": [5, 4, 3, 2]},
            index=pd.date_range("2026-12-10", periods=4, tz="America/Santiago"))
        with patch("pilot.yf", Mock(Ticker=Mock(return_value=source))), patch("pilot.FIELDS", {}):
            pilot.capture(self.db, "CHILE.SN", STAMP, 1000)
        self.assertEqual(self.db.execute("SELECT day,close_clp FROM prices").fetchall(), [("2026-12-10",100)])

    def test_api_window_excludes_infinity_before_limiting(self):
        folder = self.enterContext(TemporaryDirectory())
        self.enterContext(patch.object(api, "DATABASE", Path(folder)/"series.db"))
        client = self.enterContext(TestClient(api.app, raise_server_exceptions=False))
        with closing(sqlite3.connect(api.DATABASE)) as db:
            self.db.backup(db)
            db.execute("""INSERT INTO metrics(captured,ticker,status,alerts,price_date)
                          VALUES (?,'CHILE.SN','REVISAR','[]',?)""", (STAMP, DAY.isoformat()))
            for pos in (1, 30, 31):
                with self.subTest(position=pos):
                    bars = [((DAY-timedelta(days=i-1)).isoformat(), float("inf") if i==pos else 100+i, STAMP)
                            for i in range(1, 33)]
                    db.executemany("INSERT OR REPLACE INTO prices VALUES ('CHILE.SN',?,?,?,5,0)", bars)
                    db.commit()
                    expected = [100+i for i in range(32, 0, -1) if i!=pos]
                    listing = client.get("/api/stocks")
                    detail = client.get("/api/stocks/CHILE")
                    self.assertEqual((listing.status_code,detail.status_code), (200,200))
                    self.assertEqual(listing.json()["stocks"][0]["closes"], expected[-30:])
                    self.assertEqual([p["close_clp"] for p in detail.json()["prices"]], expected)
                    self.assertEqual(db.execute("SELECT count(*) FROM prices").fetchone()[0], 32)

    def test_recent_trade_resets_warning(self):
        m = self.process([None, 0, 7, 0, 0])
        self.assertEqual(m["price"], 102)
        self.assertIsNone(m["sources"]["price_observation"]["warning"])

    def test_no_trade(self):
        m = self.process([0, None, 0])
        self.assertEqual((m["price_date"], m["price"], m["score"]), (None, None, None))
        self.assertIn("PRECIO_AUSENTE_O_ANTIGUO", m["alerts"])

    def test_abort_before_capture(self):
        remote = Mock()
        with patch("etl.dollar", return_value=(None, None, None)), \
             patch("etl.capture") as capture, patch("etl.dividendera.update") as update, \
             patch("etl.migrate", side_effect=AssertionError("write before FX")):
            for destination in (None, remote):
                with self.assertRaisesRegex(RuntimeError, "FX"):
                    etl.run(self.db, remote=destination)
            remote.initialize.assert_not_called()
            capture.assert_not_called()
            update.assert_not_called()
        self.assertEqual(self.db.execute("SELECT captured FROM runs").fetchall(), [(STAMP,)])
        self.assertEqual(self.db.execute("SELECT captured FROM published").fetchall(), [(STAMP,)])


class DollarTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch("pilot.time.sleep"))
        self.enterContext(patch("pilot.logging.warning"))
        self.primary = self.enterContext(patch("pilot.requests.get"))
        self.primary.side_effect = TimeoutError
        self.history = self.enterContext(patch("pilot.yf.Ticker")).return_value.history

    def test_skip_bad_and_future_labels(self):
        self.history.return_value = pd.DataFrame(
            {"Close": [900, 0, -1, float("inf"), None, 1100]},
            index=pd.date_range("2026-12-13", periods=6, tz="Europe/London"))
        self.assertEqual(pilot.dollar(DAY), (900, "2026-12-13", "CLP=X"))

    def test_future_then_boolean_and_malformed_label(self):
        self.primary.side_effect = None
        self.history.return_value = pd.DataFrame({"Close": [1000]}, index=pd.to_datetime(["2026-12-17"]))
        for label, value in [("2026-12-17", True), ("2026-12-17bad", 999), ("2026-12-17X01:00", 999)]:
            with self.subTest(label=label):
                self.primary.return_value.json.return_value = {"serie": [
                    {"fecha": "2026-12-18", "valor": 900}, {"fecha": label, "valor": value}]}
                self.assertEqual(pilot.dollar(DAY), (1000, "2026-12-17", "CLP=X"))

    def test_valid_iso_label_keeps_calendar_day(self):
        self.primary.side_effect = None
        self.primary.return_value.json.return_value = {"serie": [
            {"fecha": "2026-12-17T00:00:00.000Z", "valor": 950}]}
        self.assertEqual(pilot.dollar(DAY), (950, "2026-12-17", "mindicador.cl"))

    def test_invalid_offset_with_and_without_fallback(self):
        self.primary.side_effect = None
        for offset in ("+00:99", "+03:60", "-2400", "+0060"):
            self.primary.return_value.json.return_value = {"serie": [
                {"fecha": "2026-12-18", "valor": 900},
                {"fecha": f"2026-12-17T00:00:00{offset}", "valor": 999}]}
            for rate in (1000, None):
                with self.subTest(offset=offset, fallback=rate):
                    self.history.return_value = pd.DataFrame(
                        {"Close": [rate]}, index=pd.to_datetime(["2026-12-17"]))
                    expected = (1000, "2026-12-17", "CLP=X") if rate else (None, None, None)
                    self.assertEqual(pilot.dollar(DAY), expected)

    def test_boolean_fallback_with_and_without_older_rate(self):
        self.primary.side_effect = None
        self.primary.return_value.json.return_value = {"serie": [
            {"fecha": "2026-12-18", "valor": 900}, {"fecha": "2026-12-17", "valor": True}]}
        for values in (pd.array([True], dtype="boolean"), pd.array([np.bool_(True)], dtype=object),
                       pd.array([1000, np.bool_(True)], dtype=object)):
            with self.subTest(dtype=values.dtype, count=len(values)):
                self.history.return_value = pd.DataFrame(
                    {"Close": values}, index=pd.date_range(end=DAY, periods=len(values)))
                expected = (1000, "2026-12-16", "CLP=X") if len(values) == 2 else (None, None, None)
                self.assertEqual(pilot.dollar(DAY), expected)

    def test_valid_iso_offsets_keep_label_day(self):
        self.primary.side_effect = None
        for offset in ("+23:59", "-0300", "+0000"):
            with self.subTest(offset=offset):
                self.primary.return_value.json.return_value = {"serie": [
                    {"fecha": f"2026-12-17T00:00:00{offset}", "valor": 950}]}
                self.assertEqual(pilot.dollar(DAY), (950, "2026-12-17", "mindicador.cl"))
        self.history.assert_not_called()

    def test_year_boundary_and_midnight(self):
        self.history.return_value = pd.DataFrame({"Close": [1000, 1100]},
            index=pd.date_range("2026-12-31", periods=2, tz="Europe/London"))
        self.assertEqual(pilot.dollar(date(2026, 12, 31)), (1000, "2026-12-31", "CLP=X"))

    def test_primary_latest_valid(self):
        self.primary.side_effect = None
        self.primary.return_value.json.return_value = {"serie": [
            {"fecha": "2026-12-18", "valor": 1200}, {"fecha": "2026-12-10", "valor": 980},
            {"fecha": "2026-12-16", "valor": 990}, {"fecha": "2026-12-17", "valor": None}]}
        self.assertEqual(pilot.dollar(DAY), (990, "2026-12-16", "mindicador.cl"))
        self.history.assert_not_called()

    def test_age_limit(self):
        self.history.return_value = pd.DataFrame({"Close": [980]}, index=pd.to_datetime(["2026-12-10"]))
        self.assertEqual(pilot.dollar(DAY), (980, "2026-12-10", "CLP=X"))
        self.assertEqual(pilot.dollar(date(2026, 12, 18)), (None, None, None))
