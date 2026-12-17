import sqlite3
import unittest
from contextlib import closing
from datetime import date, timedelta
from unittest.mock import patch

import pandas as pd

from etl import ROOT, add_stakes, dividends, liquidity, market_sessions, migrate, rescore_turso, save
from financial import apply_score, calculate, resolve_shares, score
from pilot import capture
from test_turso import InMemoryDestination


class LiquidityTests(unittest.TestCase):
    @patch("pilot.yf.Ticker")
    def test_capture_excludes_intraday_price_and_turnover(self, ticker):
        source = ticker.return_value
        source.info = {"currency": "CLP", "financialCurrency": "CLP", "sharesOutstanding": 10}
        source.history.return_value = pd.DataFrame(
            {"Close": [100.5, 103, 108], "Volume": [20, 0, 9], "Dividends": [1.5, 0, 5]},
            index=pd.date_range("2026-12-15", periods=3, tz="America/Santiago"))
        with closing(sqlite3.connect(":memory:")) as db, patch("pilot.FIELDS", {}):
            migrate(db)
            stamp = "2026-12-17T18:30:00+00:00"
            db.execute("INSERT INTO runs(captured) VALUES (?)", (stamp,))
            amounts, events = capture(db, "CHILE.SN", stamp, 1000)
            self.assertEqual(amounts, {date(2026, 12, 15): 2010, date(2026, 12, 16): 0})
            self.assertEqual(events, [{"ex_date": "2026-12-15", "amount": 1.5}])
            self.assertEqual(db.execute("SELECT max(day) FROM prices").fetchone(), ("2026-12-16",))

    def test_trading_calendar_and_zero_volume(self):
        today = date(2026, 12, 17)
        days = [today - timedelta(days=i) for i in range(90)]
        amounts = {day: 100_000_000 if i >= 9 else 0 for i, day in enumerate(days)}
        reference = {d: 1 for d in days}
        other = {**reference, today - timedelta(days=100): 1}
        future = today + timedelta(days=1)
        sessions = market_sessions({"COPEC.SN": {**reference, future: 1},
                                    "CHILE.SN": {**other, future: 1}}, today)
        self.assertEqual(sessions, sorted(days))
        m = liquidity({**amounts, future: 1}, sessions, today)
        self.assertEqual(m["days_since_trade"], 9)
        self.assertEqual(m["turnover_30_mm"], 70)
        self.assertEqual(m["turnover_90_mm"], 90)
        self.assertEqual(m["presence_90_pct"], 90)

    def test_missing_window_is_not_zero(self):
        today = date(2026, 12, 17)
        sessions = [today - timedelta(days=i) for i in reversed(range(90))]
        m = liquidity({day: 0 for day in sessions[1:]}, sessions, today)
        self.assertEqual(m["turnover_30_mm"], 0)
        self.assertNotIn("turnover_90_mm", m)
        self.assertNotIn("presence_90_pct", m)
        self.assertIsNone(m["last_trade"])
        self.assertNotIn("turnover_30_mm", liquidity({}, [], today))


class StakeTests(unittest.TestCase):
    def test_only_recent_common_trades_and_known_ownership(self):
        today = date(2026, 12, 17)
        common = today - timedelta(days=6)
        parent, child = "ALMENDRAL.SN", "ENTEL.SN"
        amounts = {parent: {today: 0, common: 1000}, child: {today: 200, common: 500}}
        rows = [dict(ticker=t, captured="a", status="PARCIAL", shares=n, sources={})
                for t, n in [(parent, 18_017_579_131), (child, 302_017_113)]]
        with closing(sqlite3.connect(":memory:")) as db:
            db.execute("CREATE TABLE prices(ticker,day,close_clp,captured)")
            db.executemany("INSERT INTO prices VALUES (?,?,?,'a')", [
                (parent, common.isoformat(), 42.98), (child, common.isoformat(), 5950),
                (parent, today.isoformat(), 42.98), (child, today.isoformat(), 6300)])
            for day in [today - timedelta(days=1), today + timedelta(days=2)]:
                add_stakes(db, rows, amounts, day)
                self.assertNotIn("stake", rows[0]["sources"])
            add_stakes(db, rows, amounts, today)
            result = rows[0]["sources"]["stake"]
            self.assertEqual(result["price_date"], common.isoformat())
            self.assertAlmostEqual(result["gross_per_share"], 54.71106, places=5)
            self.assertAlmostEqual(result["discount_pct"], 21.4418, places=4)


class FinancialTests(unittest.TestCase):
    def setUp(self):
        self.days = ["2026-09-30", "2026-06-30", "2026-03-31", "2025-12-31", "2025-09-30"]
        self.facts = {day: {
            "Net Income Common Stockholders": 25, "Net Income": 35, "Operating Revenue": 100,
            "Total Revenue": 120, "Operating Income": 30, "Depreciation And Amortization": 10,
            "Stockholders Equity": 500, "Ordinary Shares Number": 100, "Total Assets": 5000,
            "Total Debt": 300, "Cash And Cash Equivalents": 100, "Free Cash Flow": 10,
        } for day in self.days}
        self.dates = {name: self.days[0] for name in
                      ("quarterly_income_stmt", "quarterly_balance_sheet", "quarterly_cashflow")}

    def metrics(self, bank=False):
        return calculate(dict(price_date="2026-12-14", price=10, yahoo_shares=50,
                              dividend_yield_ttm_pct=5), self.facts, self.dates,
                         date(2026, 12, 15), bank, False, None, [], [])

    def test_consolidated(self):
        self.assertEqual(resolve_shares(95, 100, None, [])[0], 95)
        self.assertEqual(resolve_shares(94, 100, None, [])[0], 100)
        self.assertEqual(resolve_shares(50, 100, 120, [])[0], 120)
        m = self.metrics()
        self.assertEqual(m["status"], "PARCIAL")
        self.assertEqual((m["eps"], m["bvps"], m["pe"], m["pb"]), (1, 5, 10, 2))
        self.assertEqual(m["revenue_ttm"], 400)
        self.assertAlmostEqual(m["graham"] ** 2, 112.5)
        self.assertEqual(m["ev_ebitda"], 7.5)
        self.assertEqual(m["fcf_yield"], 4)

    def test_gap_and_bank(self):
        del self.facts[self.days[1]]
        m = self.metrics(True)
        self.assertEqual(m["status"], "REVISAR")
        self.assertIsNone(m["income_ttm"])
        self.assertIsNone(m.get("score"))
        self.assertNotIn("SIN_EBITDA_TTM", m["alerts"])

    def test_closing_equity_and_coverage(self):
        del self.facts[self.days[-1]]
        m = self.metrics()
        self.assertEqual((m["roe"], m["roe_method"], m["cobertura_score_pct"]), (20, "cierre", 85))
        self.assertEqual(m["score_solidez_crecimiento"], 75)
        self.assertIsNone(m["score_parts"]["income_yoy"])
        warnings = []
        self.assertEqual(resolve_shares(106, 100, None, warnings)[0], 106)
        self.assertIn("ACCIONES_YAHOO_MAYOR_A_BALANCE", warnings)

    def test_valuation_scales_and_book_cap(self):
        m = self.metrics()
        m.update(pe=6, pb=.7, margin=35, ev_ebitda=5, roe=8)
        score(m, False, [])
        self.assertEqual(m["score_valoracion"], 100)
        self.assertEqual(m["score_parts"]["pe"], 16)
        m.update(roe=7.99)
        score(m, False, [])
        self.assertEqual(m["score_parts"]["pb"], 4)
        m.update(pb=2.8)
        score(m, False, [])
        self.assertEqual(m["score_parts"]["pb"], 2)  # cap, not a 50% haircut
        m.update(pe=22, pb=3.5, margin=0, ev_ebitda=14)
        score(m, False, [])
        self.assertEqual(m["score_valoracion"], 0)
        self.assertEqual(m["cobertura_score_pct"], 100)

    def test_bank_and_retail(self):
        m = self.metrics(True)
        m.update(pe=4, pb=.5, roe=7, dividend_yield_ttm_pct=7)
        score(m, True, [])
        p = m["score_parts"]
        self.assertEqual((p["pe"], p["pb"], p["dividends"]), (21, 6.5, 10))
        self.assertNotIn("ev_ebitda", p)
        m = self.metrics()
        m.update(industry_tag="Retail + Banco", dividend_yield_ttm_pct=3.5, fcf_yield=50)
        first = score(m, False, [])
        self.assertEqual(m["score_parts"]["dividends"], 5)
        self.assertIn("ev_ebitda", m["score_parts"])
        self.assertIn("leverage", m["score_parts"])
        self.assertNotIn("fcf", m["score_parts"])
        m["fcf_yield"] = None
        self.assertEqual(score(m, False, []), first)
        m["dividend_yield_ttm_pct"] = None
        score(m, False, [])
        self.assertEqual(m["cobertura_score_pct"], 90)

    def test_coverage_threshold_and_penalty_order(self):
        m = self.metrics()
        m.update(income_yoy=None, revenue_yoy=None, fcf_yield=None, ev_ebitda=None,
                 pe=6, pb=.7, margin=35, leverage=4, roe=20)
        apply_score(m, False)
        self.assertEqual(m["cobertura_score_pct"], 65)
        self.assertEqual(m["score"], round(100 * (16 + 8 + 6 + 25 + 2) / 65 - 3, 2))
        self.assertEqual((m["score_valoracion"], m["score_calidad"], m["score_solidez_crecimiento"]),
                         (100, 100, 20))
        m["margin"] = None
        apply_score(m, False)
        self.assertIsNone(m["score"])
        self.assertIsNone(m["score_valoracion"])
        self.assertEqual(m["status"], "REVISAR")
        self.assertIn("COBERTURA_INSUFICIENTE", m["data_alerts"])

    def test_debt_and_loss(self):
        m = self.metrics()
        for multiple, penalty in [(-1, 0), (3.5, 0), (4, -3), (4.75, -7.5), (6, -15), (7, -15)]:
            m["leverage"] = multiple
            score(m, False, [])
            self.assertEqual(m["score_parts"]["debt"], penalty)
        m.update(ebitda_ttm=0, leverage=None, net_debt=5)
        score(m, False, ["UTILIDAD_NEGATIVA"])
        self.assertEqual((m["score_parts"]["loss"], m["score_parts"]["debt"]), (-25, -15))
        m["net_debt"] = 0
        score(m, False, [])
        self.assertEqual(m["score_parts"]["debt"], 0)

    def test_rescore_published_only(self):
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.executescript((ROOT / "schema.sql").read_text(encoding="utf8"))
        db.executescript("""
            INSERT INTO runs(captured) VALUES ('a'),('b');
            INSERT INTO published VALUES ('a'),('b');
            INSERT INTO notes VALUES ('COPEC.SN','tesis','Watchlist','a');
        """)
        for stamp in ("a", "b"):
            m = self.metrics()
            save(db, dict(m, ticker="COPEC.SN", captured=stamp, score=1))
        remote = InMemoryDestination(db)
        rescore_turso(remote)
        rescore_turso(remote)
        self.assertEqual(remote.execute("SELECT score FROM metrics ORDER BY captured"), [(1,), (m["score"],)])
        self.assertEqual(remote.execute("SELECT body,tracking FROM notes"), [("tesis", "Watchlist")])

    def test_fallback_and_stale_cash(self):
        del self.facts[self.days[0]]["Net Income Common Stockholders"]
        self.dates["quarterly_cashflow"] = "2025-12-31"
        for data in self.facts.values():
            data["Normalized EBITDA"] = 55
        m = self.metrics()
        self.assertEqual(m["ebitda_ttm"], 220)
        self.assertEqual(m["income_ttm"], 110)
        self.assertIsNone(m["fcf_yield"])
        self.assertIn("CASHFLOW_DESACTUALIZADO", m["alerts"])

    def test_dividend_window_and_ranking(self):
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.executescript((ROOT / "schema.sql").read_text(encoding="utf8"))
        stamp = "2026-12-15T12:00:00+00:00"
        db.execute("INSERT INTO runs(captured) VALUES (?)", (stamp,))
        db.execute("INSERT INTO dividend_cache VALUES ('CHILE.SN',?)", (stamp,))
        db.execute("INSERT INTO yields VALUES ('CHILE.SN',?,2026,8)", (stamp,))
        for i, day in enumerate(("2025-12-15", "2025-12-16", "2026-12-15", "2026-12-16")):
            db.execute("INSERT INTO dividends VALUES ('CHILE.SN',?,?,NULL,?,1,'$',NULL)", (stamp, i, day))
        m = dict(ticker="CHILE.SN", captured=stamp, price=100, status="REVISAR", alerts=[])
        dividends(db, m, date(2026, 12, 15), [])
        self.assertEqual((m["calendar_yield"], m["dividend_yield_ttm_pct"]), (8, 2))
        save(db, m)
        self.assertEqual(db.execute("SELECT elegible_ranking FROM metrics").fetchone()[0], 0)


if __name__ == "__main__":
    unittest.main()
