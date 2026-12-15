import json
import logging
import re
import time
from datetime import date, datetime, timedelta

import requests
from bs4 import BeautifulSoup

_last_request = 0.0


def parse(html, nemo):
    soup = BeautifulSoup(html, "html.parser")
    if not soup.title or f"({nemo})" not in soup.title.get_text():
        raise ValueError("Ficha inesperada")
    yields = {}
    for block in soup.select("div.dividendos"):
        year = int(block.find_previous("h4").get_text(strip=True))
        match = re.search(r"Rendimiento\s*([\d.,]+)\s*%", block.get_text(" ", strip=True))
        if match:
            yields[year] = float(match[1].replace(",", "."))

    # Next.js splits the serialized data across several push calls.
    chunks = []
    for script in soup.find_all("script"):
        text = script.string or ""
        if text.startswith("self.__next_f.push([1,"):
            chunks.append(json.JSONDecoder().raw_decode(text.split("push(", 1)[1])[0][1])
    payments = {}
    for obj in re.findall(r'\{[^{}]*"pago":[^{}]*\}', "".join(chunks)):
        item = json.loads(obj)
        if item.get("nemo") != nemo:
            continue
        dates = [date.fromisoformat(item[k].removeprefix("$D")[:10]).isoformat()
                 for k in ("fecha", "pago")]
        payments[item["id"]] = (*dates, float(item["valor"]), item["moneda"].replace("$$", "$"),
                                item["descripcion"])
    if not yields or not payments:
        raise ValueError("Sin historial o rendimiento verificable")
    return yields, payments


def update(db, ticker, nemo, now, today, force):
    global _last_request
    cached = db.execute("SELECT max(fetched) FROM dividend_cache WHERE ticker=?", (ticker,)).fetchone()[0]
    if force or not cached or now - datetime.fromisoformat(cached) >= timedelta(days=7):
        try:
            time.sleep(max(0, 2.5 - (time.monotonic() - _last_request)))
            _last_request = time.monotonic()
            response = requests.get(f"https://dividendera.cl/{nemo}", timeout=25)
            response.raise_for_status()
            yields, payments = parse(response.content.decode("utf-8"), nemo)
            stamp = now.isoformat()
            with db:
                db.execute("INSERT INTO dividend_cache VALUES (?,?)", (ticker, stamp))
                db.executemany("INSERT INTO yields VALUES (?,?,?,?)",
                               [(ticker, stamp, y, pct) for y, pct in yields.items()])
                db.executemany("INSERT INTO dividends VALUES (?,?,?,?,?,?,?,?)",
                               [(ticker, stamp, key, *v) for key, v in payments.items()])
            cached = stamp
        except Exception as exc:
            logging.warning("%s Dividendera: %s; respaldo=%s", ticker, exc, cached)
    if not cached:
        return False
    count, last, upcoming = db.execute("""
        SELECT count(*), max(payment) FILTER(WHERE payment<=?), min(payment) FILTER(WHERE payment>?)
        FROM dividends WHERE ticker=? AND fetched=?""", (today, today, ticker, cached)).fetchone()
    pct = db.execute("SELECT pct FROM yields WHERE ticker=? AND fetched=? AND year=?",
                     (ticker, cached, int(today[:4]))).fetchone()
    logging.info("%s Dividendera %s: %d pagos; ultimo=%s proximo=%s rendimiento %s=%s%%",
                 ticker, cached, count, last, upcoming, today[:4], pct[0] if pct else "N/D")
    return bool(pct) and now - datetime.fromisoformat(cached) < timedelta(days=7)
