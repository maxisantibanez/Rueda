PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS companies (
    ticker TEXT PRIMARY KEY, nemo TEXT NOT NULL UNIQUE, sector TEXT NOT NULL,
    es_banco INTEGER NOT NULL, es_holding INTEGER NOT NULL, expected_currency TEXT NOT NULL
);
INSERT OR IGNORE INTO companies VALUES
    ('CHILE.SN','CHILE','Banca',1,0,'CLP'),
    ('COPEC.SN','COPEC','Industrial',0,1,'USD'),
    ('FALABELLA.SN','FALABELLA','Retail',0,0,'CLP'),
    ('SQM-B.SN','SQM-B','Minería',0,0,'USD');

CREATE TABLE IF NOT EXISTS runs (
    captured TEXT PRIMARY KEY, fx REAL CHECK(fx>0), fx_date TEXT, fx_source TEXT
);
CREATE TABLE IF NOT EXISTS prices (
    ticker TEXT REFERENCES companies, day TEXT, close_clp REAL NOT NULL CHECK(close_clp>0),
    captured TEXT REFERENCES runs, volume INTEGER, split REAL, PRIMARY KEY(ticker, day)
);
CREATE TABLE IF NOT EXISTS snapshots (
    ticker TEXT REFERENCES companies, captured TEXT REFERENCES runs,
    currency TEXT NOT NULL, shares INTEGER, PRIMARY KEY(ticker,captured)
);
CREATE TABLE IF NOT EXISTS facts (
    ticker TEXT, captured TEXT, period TEXT, statement TEXT, field TEXT,
    raw REAL NOT NULL, unit TEXT NOT NULL, clp REAL,
    PRIMARY KEY(ticker,period,statement,field,captured),
    FOREIGN KEY(ticker,captured) REFERENCES snapshots
);
CREATE TABLE IF NOT EXISTS dividend_cache (
    ticker TEXT REFERENCES companies, fetched TEXT, PRIMARY KEY(ticker,fetched)
);
CREATE TABLE IF NOT EXISTS dividends (
    ticker TEXT, fetched TEXT, source_id INTEGER, source_date TEXT, payment TEXT NOT NULL,
    amount REAL NOT NULL, symbol TEXT NOT NULL, description TEXT,
    PRIMARY KEY(ticker,fetched,source_id),
    FOREIGN KEY(ticker,fetched) REFERENCES dividend_cache
);
CREATE TABLE IF NOT EXISTS yields (
    ticker TEXT, fetched TEXT, year INTEGER, pct REAL NOT NULL,
    PRIMARY KEY(ticker,fetched,year),
    FOREIGN KEY(ticker,fetched) REFERENCES dividend_cache
);
CREATE TABLE IF NOT EXISTS metrics (
    captured TEXT REFERENCES runs, ticker TEXT REFERENCES companies,
    status TEXT NOT NULL CHECK(status IN ('VERIFICADO','PARCIAL','REVISAR')),
    elegible_ranking INTEGER GENERATED ALWAYS AS (status <> 'REVISAR') STORED,
    alerts TEXT NOT NULL, sources TEXT, score_parts TEXT, trend TEXT,
    price_date TEXT, price REAL, period TEXT, balance_date TEXT, cashflow_date TEXT,
    yahoo_shares INTEGER, balance_shares INTEGER, difference_pct REAL,
    shares INTEGER, share_method TEXT, market_cap_mm REAL,
    revenue_ttm REAL, income_ttm REAL, equity REAL, assets REAL, net_debt REAL,
    ebitda_ttm REAL, fcf_ttm REAL, eps REAL, bvps REAL, pe REAL, pb REAL, ps REAL,
    ev_ebitda REAL, fcf_yield REAL, graham REAL, margin REAL, roe REAL,
    leverage REAL, revenue_yoy REAL, income_yoy REAL,
    dividend_capture TEXT, calendar_yield REAL, dividend_sum REAL, dividend_yield_ttm_pct REAL,
    score REAL CHECK(score BETWEEN 0 AND 100),
    roe_method TEXT, data_alerts TEXT, financial_alerts TEXT, industry_tag TEXT,
    score_valoracion REAL, score_calidad REAL, score_solidez_crecimiento REAL,
    cobertura_score_pct INTEGER, score_total REAL GENERATED ALWAYS AS (score) VIRTUAL,
    PRIMARY KEY(captured,ticker)
);
CREATE INDEX IF NOT EXISTS ranking ON metrics(captured,score DESC,ticker) WHERE elegible_ranking=1;
CREATE TABLE IF NOT EXISTS published (
    captured TEXT PRIMARY KEY REFERENCES runs
);
CREATE TABLE IF NOT EXISTS notes (
    ticker TEXT PRIMARY KEY REFERENCES companies, body TEXT NOT NULL,
    tracking TEXT NOT NULL, updated TEXT NOT NULL
);
