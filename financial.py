from datetime import date
from math import sqrt


def ratio(a, b, scale=1):
    if a is not None and b is not None and b > 0:
        return a / b * scale


def resolve_shares(yahoo, balance, override, warnings):
    yahoo = yahoo if yahoo and yahoo > 0 else None
    balance = balance if balance and balance > 0 else None
    delta = abs(yahoo - balance) * 100 / balance if yahoo and balance else None
    if delta is None:
        warnings.append("ACCIONES_SIN_CONTRASTE")
    elif delta > 5 and yahoo > balance:
        warnings.append("ACCIONES_YAHOO_MAYOR_A_BALANCE")
    elif delta > 5:
        warnings.append("MULTI_SERIE_O_DIFERENCIA_ACCIONES")
    if override:
        warnings.append("ACCIONES_MANUALES")
        return override, "override", delta
    if balance and (not yahoo or (delta > 5 and balance > yahoo)):
        return balance, "balance", delta
    return yahoo, "sharesOutstanding" if yahoo else None, delta


MIN_COVERAGE = 65


def debt_penalty(m):
    if m.get("ebitda_ttm") is not None and m["ebitda_ttm"] <= 0 and (m.get("net_debt") or 0) > 0:
        return -15
    return -round(min(15, max(0, ((m.get("leverage") or 0) - 3.5) * 6)), 4)


def score(m, bank, flags):
    # Each rule records the input and the two endpoints for the published audit.
    valuation = {"pe": (m["pe"], 22, 6, 21 if bank else 16)}
    if not bank:
        valuation["ev_ebitda"] = (m["ev_ebitda"], 14, 5, 10)
    valuation["pb"] = (m["pb"], 3.5, .7, 13 if bank else 8)
    valuation["graham"] = (m["margin"], 0, 35, 6)
    quality = {"roe": (m["roe"], 0, 20, 25)}
    if bank or m.get("industry_tag") == "Retail + Banco":
        quality["dividends"] = (m.get("dividend_yield_ttm_pct"), 0, 7, 10)
    else:
        quality["fcf"] = (m["fcf_yield"], 0, 10, 10)
    strength = {}
    if bank:
        strength["capital"] = (ratio(m["equity"], m["assets"], 100), 0, 10, 10)
    else:
        strength["leverage"] = (m["leverage"], 5, 0, 10)
    strength["income_yoy"] = (m["income_yoy"], 0, 20, 10)
    strength["revenue_yoy"] = (m["revenue_yoy"], 0, 10, 5)

    parts, scales, blocks = {}, {}, {}
    for name, rules in (("score_valoracion", valuation), ("score_calidad", quality),
                        ("score_solidez_crecimiento", strength)):
        earned = available = 0
        for key, (value, start, end, weight) in rules.items():
            scales[key] = (start, end, weight)
            if value is None:
                parts[key] = None
                continue
            available += weight
            fraction = min(1, max(0, (value - start) / (end - start)))
            if key == "pb" and m["roe"] is not None and m["roe"] < 8:
                fraction = min(.5, fraction)
            parts[key] = round(weight * fraction, 4)
            earned += parts[key]
        blocks[name] = (earned, available)

    coverage = sum(weight for _, weight in blocks.values())
    m["cobertura_score_pct"] = coverage
    m.setdefault("sources", {})["score_scales"] = scales
    for name, (earned, available) in blocks.items():
        m[name] = round(100 * earned / available, 2) if available and coverage >= MIN_COVERAGE else None
    parts["loss"] = -25 if "UTILIDAD_NEGATIVA" in flags else 0
    parts["debt"] = 0 if bank else debt_penalty(m)
    m["score_parts"] = parts
    if coverage < MIN_COVERAGE:
        return None
    base = 100 * sum(earned for earned, _ in blocks.values()) / coverage
    return round(max(0, min(100, base + parts["loss"] + parts["debt"])), 2)


def apply_score(m, bank):
    total = score(m, bank, m["financial_alerts"])
    if total is None:
        m["status"] = "REVISAR"
        for key in ("data_alerts", "alerts"):
            if "COBERTURA_INSUFICIENTE" not in m[key]:
                m[key].append("COBERTURA_INSUFICIENTE")
    m["score"] = None if m["status"] == "REVISAR" else total


def calculate(m, facts, dates, today, bank, holding, override, errors, warnings):
    flags = ["HOLDING"] if holding else []
    sources = {}

    def pick(day, *keys):
        for key in keys:
            value = facts.get(day, {}).get(key)
            if value is not None:
                sources.setdefault(day, {})[keys[0]] = key
                return value

    def stale(day, limit):
        return not day or not 0 <= (today - date.fromisoformat(day)).days <= limit

    end = m["period"] = dates.get("quarterly_income_stmt")
    bal = m["balance_date"] = dates.get("quarterly_balance_sheet")
    flow = m["cashflow_date"] = dates.get("quarterly_cashflow")
    if stale(m["price_date"], 7) or not m["price"]:
        errors.append("PRECIO_AUSENTE_O_ANTIGUO")
    if stale(end, 180):
        errors.append("RESULTADOS_AUSENTES_O_ANTIGUOS")
    if not bal or bal != end:
        errors.append("BALANCE_NO_ALINEADO")
    balance = m["balance_shares"] = pick(bal, "Ordinary Shares Number", "Share Issued")
    shares, m["share_method"], m["difference_pct"] = resolve_shares(
        m["yahoo_shares"], balance, override, warnings)
    m["shares"] = shares
    if not shares:
        errors.append("SIN_ACCIONES")
    cap = m["price"] * shares if shares and m["price"] else None
    m["market_cap_mm"] = ratio(cap, 1_000_000)
    equity = m["equity"] = pick(bal, "Stockholders Equity", "Common Stock Equity")
    m["assets"] = pick(bal, "Total Assets")
    if equity is None:
        errors.append("SIN_PATRIMONIO")
    elif equity <= 0:
        flags.append("PATRIMONIO_NO_POSITIVO")

    # All issuers in this universe use calendar quarters. Never bridge a gap.
    quarters = []
    if end:
        d = date.fromisoformat(end)
        for i in range(8):
            year, q = divmod(d.year * 4 + (d.month - 1) // 3 - i, 4)
            quarters.append(f"{year}-{('03-31','06-30','09-30','12-31')[q]}")
    trend = m["trend"] = []
    for day in quarters:
        trend.append({"date": day, "revenue": pick(day, "Operating Revenue", "Total Revenue"),
                      "income": pick(day, "Net Income Common Stockholders", "Net Income")})

    def total(values):
        if len(values) == 4 and None not in values:
            return sum(values)

    for key in ("income", "revenue"):
        m[key + "_ttm"] = total([r[key] for r in trend[:4]])
        for i, row in enumerate(trend[:4]):
            prior = trend[i + 4][key]
            change = ratio(row[key], prior)
            row[key + "_yoy"] = (change - 1) * 100 if change is not None else None
        m[key + "_yoy"] = trend[0][key + "_yoy"] if trend else None
        if m[key + "_yoy"] is None:
            warnings.append("YOY_NO_DISPONIBLE_" + key.upper())
    income = m["income_ttm"]
    if income is None:
        errors.append("SIN_UTILIDAD_TTM")
    elif income < 0:
        flags.append("UTILIDAD_NEGATIVA")
    if m["revenue_ttm"] is None and not bank:
        warnings.append("SIN_INGRESOS_TTM")
    old = pick(quarters[4], "Stockholders Equity", "Common Stock Equity") if end else None
    mean = (old + equity) / 2 if old is not None and equity is not None else None
    base = mean if old is not None else equity
    m["roe"] = ratio(income, base, 100)
    m["roe_method"] = ("promedio" if old is not None else "cierre") if m["roe"] is not None else None
    sources["roe_base"] = base
    sources["roe_method"] = m["roe_method"]
    if m["roe_method"] == "cierre":
        warnings.append("ROE_PATRIMONIO_CIERRE")
    if m["roe"] is None:
        warnings.append("SIN_ROE")
    m["pe"], m["pb"], m["ps"] = ratio(cap, income), ratio(cap, equity), ratio(cap, m["revenue_ttm"])
    eps, bvps = m["eps"], m["bvps"] = ratio(income, shares), ratio(equity, shares)
    if (eps or 0) > 0 and (bvps or 0) > 0 and m["price"]:
        m["graham"] = sqrt(22.5 * eps * bvps)
        m["margin"] = 100 * (1 - m["price"] / m["graham"])
    else:
        m["graham"] = m["margin"] = None

    if bank:
        if not m["assets"]:
            warnings.append("SIN_ACTIVOS")
    else:
        debt, cash = pick(bal, "Total Debt"), pick(bal, "Cash And Cash Equivalents")
        net = m["net_debt"] = debt - cash if None not in (debt, cash) else None
        ebitda = None
        for key in ("EBITDA", "Normalized EBITDA", "Operating Income + D&A"):
            if key == "Operating Income + D&A":
                values = []
                for day in quarters[:4]:
                    op = pick(day, "Operating Income")
                    da = pick(day, "Depreciation And Amortization",
                              "Depreciation And Amortization In Income Statement")
                    values.append(op + da if None not in (op, da) else None)
            else:
                values = [pick(day, key) for day in quarters[:4]]
            ebitda = total(values)
            if ebitda is not None:
                sources["ebitda_ttm"] = key
                break
        m["ebitda_ttm"] = ebitda
        m["leverage"] = ratio(net, ebitda)
        m["ev_ebitda"] = ratio(cap + net if None not in (cap, net) else None, ebitda)
        if net is None:
            warnings.append("SIN_DEUDA_NETA")
        if ebitda is None:
            warnings.append("SIN_EBITDA_TTM")
        elif (m["leverage"] or 0) > 4 or (ebitda <= 0 and (net or 0) > 0):
            flags.append("ALTA_DEUDA")
        m["fcf_ttm"] = None
        if end and flow and (date.fromisoformat(end) - date.fromisoformat(flow)).days > 100:
            warnings.append("CASHFLOW_DESACTUALIZADO")
        else:
            m["fcf_ttm"] = total([pick(day, "Free Cash Flow") for day in quarters[:4]])
            if m["fcf_ttm"] is None:
                warnings.append("SIN_FCF_TTM")
        m["fcf_yield"] = ratio(m["fcf_ttm"], cap, 100)

    m["sources"] = sources
    m["data_alerts"] = errors + warnings
    m["financial_alerts"] = flags
    m["alerts"] = errors + warnings + flags
    m["status"] = "REVISAR" if errors else "PARCIAL" if warnings else "VERIFICADO"
    apply_score(m, bank)
    return m
