import sqlite3
import unittest
from datetime import date

from etl import ROOT, dividends, save
from financial import calculate, resolve_shares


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
        warnings = []
        self.assertEqual(resolve_shares(106, 100, None, warnings)[0], 106)
        self.assertIn("ACCIONES_YAHOO_MAYOR_A_BALANCE", warnings)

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
