import { getCatalogAsset } from "@/lib/data/marketCatalog";
import type { AccountType, AssetClass, Holding, ZakatCategory } from "@/types/finance";

export type BrokerageFormat =
  | "Fidelity"
  | "Vanguard"
  | "Charles Schwab"
  | "Robinhood"
  | "E*TRADE"
  | "M1 Finance"
  | "Alight 401(k)"
  | "Interactive Brokers"
  | "Generic CSV";

export interface BrokerageImportResult {
  brokerage: BrokerageFormat;
  holdings: Holding[];
  skippedRows: number;
}

/**
 * RFC-4180 compliant CSV parser handling quoted fields, embedded commas, and CRLF/LF.
 */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

function parseMoney(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[$,%\s]/g, "").replace(/^\((.+)\)$/, "-$1");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function inferAccountType(rawAccount: string | undefined): AccountType {
  const s = (rawAccount || "").toLowerCase();
  if (s.includes("roth")) return "Roth";
  if (
    s.includes("401") ||
    s.includes("ira") ||
    s.includes("403") ||
    s.includes("rollover") ||
    s.includes("sep") ||
    s.includes("traditional") ||
    s.includes("pension")
  ) {
    return "Tax-Deferred";
  }
  return "Taxable";
}

function inferZakatCategory(assetClass: AssetClass): ZakatCategory {
  if (assetClass === "Cash" || assetClass === "Fixed Income") return "cash_equivalent";
  if (assetClass === "Commodities") return "gold_silver";
  return "long_term_equity";
}

function detectBrokerage(headersLower: string[]): BrokerageFormat {
  const joined = headersLower.join("|");
  if (joined.includes("cost basis total") || joined.includes("average cost basis")) return "Fidelity";
  if (joined.includes("investment name") && joined.includes("share price")) return "Vanguard";
  if (joined.includes("trans code") || (joined.includes("instrument") && joined.includes("activity date")))
    return "Robinhood";
  if (joined.includes("average cost") && (joined.includes("instrument") || joined.includes("equity")))
    return "Robinhood";
  if (joined.includes("qty #") || joined.includes("price paid $")) return "E*TRADE";
  if (joined.includes("slice") || joined.includes("pie") || (joined.includes("unrealized gain ($)") && joined.includes("avg. share price")))
    return "M1 Finance";
  if (
    joined.includes("fund name") ||
    joined.includes("unit price") ||
    joined.includes("investment option")
  )
    return "Alight 401(k)";
  if (joined.includes("cost basis price") || joined.includes("mark price")) return "Interactive Brokers";
  if (joined.includes("security type") || (joined.includes("symbol") && joined.includes("market value")))
    return "Charles Schwab";
  return "Generic CSV";
}

function findCol(headers: string[], candidates: string[]): number {
  for (const cand of candidates) {
    const exact = headers.findIndex((h) => h === cand);
    if (exact >= 0) return exact;
  }
  for (const cand of candidates) {
    const partial = headers.findIndex((h) => h.includes(cand));
    if (partial >= 0) return partial;
  }
  return -1;
}

/**
 * Parses brokerage positions CSV exports from Fidelity, Vanguard, Charles Schwab,
 * Robinhood (Positions & Activity CSV), E*TRADE, Interactive Brokers, Webull, or generic CSVs.
 */
export function parseBrokerageCsv(csvText: string): BrokerageImportResult {
  const allRows = parseCsvRows(csvText);
  if (allRows.length < 2) {
    throw new Error("CSV file appears empty or missing header rows.");
  }

  // Skip leading brokerage metadata banner lines until we find a header row containing Symbol/Ticker/Instrument/Fund Name
  let headerIdx = 0;
  for (let i = 0; i < Math.min(allRows.length, 15); i++) {
    const lower = allRows[i].map((c) => c.toLowerCase());
    if (
      lower.some(
        (c) =>
          c === "symbol" ||
          c === "ticker" ||
          c === "instrument" ||
          c === "fund name" ||
          c === "investment option" ||
          c.includes("symbol") ||
          c.includes("ticker")
      )
    ) {
      headerIdx = i;
      break;
    }
  }

  const headers = allRows[headerIdx].map((h) => h.toLowerCase().trim());
  const brokerage = detectBrokerage(headers);

  const symCol = findCol(headers, ["symbol", "ticker", "instrument"]);
  const nameCol = findCol(headers, [
    "fund name",
    "investment option",
    "description",
    "investment name",
    "name",
    "security",
  ]);
  const qtyCol = findCol(headers, ["quantity", "shares", "units", "qty #", "qty", "position"]);
  const priceCol = findCol(headers, [
    "last price",
    "share price",
    "unit price",
    "nav",
    "mark price",
    "price",
    "close price",
  ]);
  const balanceCol = findCol(headers, ["balance", "market value", "current value", "total value"]);
  const avgCostCol = findCol(headers, [
    "average cost basis",
    "average cost",
    "avg cost",
    "cost basis price",
    "price paid $",
    "price paid",
    "open price",
  ]);
  const totalCostCol = findCol(headers, ["cost basis total", "cost basis", "total cost"]);
  const accountCol = findCol(headers, ["account name", "account type", "account", "source", "plan"]);
  const transCodeCol = findCol(headers, ["trans code", "action", "side"]);

  // Handle Alight 401(k) CSV exports (often list Fund Name + Units/Balance without ticker symbols)
  if (brokerage === "Alight 401(k)" && symCol < 0 && nameCol >= 0) {
    const mapAlightFund = (fundName: string): { ticker: string; assetClass: AssetClass } => {
      const f = fundName.toLowerCase();
      if (/sukuk/.test(f)) return { ticker: "SPSK", assetClass: "Fixed Income" };
      if (/sharia|islamic|halal|wahed/.test(f)) return { ticker: "SPUS", assetClass: "US Equity" };
      if (/international|global|ex-us|developed|emerging|world/.test(f))
        return { ticker: "VXUS", assetClass: "International Equity" };
      if (/bond|fixed income|stable value|money market|treasury|cash/.test(f))
        return { ticker: "BND", assetClass: "Fixed Income" };
      if (/real estate|reit/.test(f)) return { ticker: "VNQ", assetClass: "Real Estate" };
      if (/small|mid|extended/.test(f)) return { ticker: "IWM", assetClass: "US Equity" };
      if (/s&p|500|large|us equity|stock/.test(f)) return { ticker: "VOO", assetClass: "US Equity" };
      return { ticker: "VTI", assetClass: "US Equity" };
    };

    const holdings: Holding[] = [];
    let skipped = 0;
    for (let r = headerIdx + 1; r < allRows.length; r++) {
      const cols = allRows[r];
      const fundName = (cols[nameCol] || "").trim();
      if (!fundName || /^(account\s+|grand\s+)?total(\s+balance|\s+value|\s+account)?$/i.test(fundName)) {
        skipped++;
        continue;
      }
      const rawUnits = qtyCol >= 0 ? Math.abs(parseMoney(cols[qtyCol])) : 0;
      const rawPrice = priceCol >= 0 ? Math.abs(parseMoney(cols[priceCol])) : 0;
      const rawBal = balanceCol >= 0 ? Math.abs(parseMoney(cols[balanceCol])) : 0;
      const mapped = mapAlightFund(fundName);
      const meta = getCatalogAsset(mapped.ticker);
      const price = rawPrice > 0 ? rawPrice : meta.price;
      const shares = rawUnits > 0 ? rawUnits : rawBal > 0 && price > 0 ? rawBal / price : 0;
      if (shares <= 0.0001) {
        skipped++;
        continue;
      }
      const acctRaw = accountCol >= 0 ? cols[accountCol] : fundName;
      const accountType: AccountType = /roth/i.test(acctRaw || "") ? "Roth" : "Tax-Deferred";
      holdings.push({
        id: `alight-${mapped.ticker}-${r}`,
        ticker: mapped.ticker,
        name: fundName,
        assetClass: mapped.assetClass,
        accountType,
        shares: Number(shares.toFixed(4)),
        costBasisPerShare: Number(price.toFixed(2)),
        currentPrice: Number(price.toFixed(2)),
        targetWeight: 0,
        daysHeld: 365,
        zakatCategory: inferZakatCategory(mapped.assetClass),
        zakatRatio: mapped.assetClass === "Fixed Income" ? 1.0 : 0.3,
      });
    }
    if (holdings.length === 0) {
      throw new Error("No valid Alight 401(k) fund balances found in this CSV.");
    }
    const totVal = holdings.reduce((s, h) => s + h.shares * (h.currentPrice ?? h.costBasisPerShare), 0);
    for (const h of holdings) {
      const mv = h.shares * (h.currentPrice ?? h.costBasisPerShare);
      h.targetWeight = totVal > 0 ? Number(((mv / totVal) * 100).toFixed(1)) : 0;
    }
    return { brokerage: "Alight 401(k)", holdings, skippedRows: skipped };
  }

  if (symCol < 0) {
    throw new Error("Could not find a Symbol, Ticker, or Instrument column in this CSV.");
  }

  // Handle Robinhood Activity CSV (aggregates Buy/Sell transactions into net holdings)
  if (brokerage === "Robinhood" && transCodeCol >= 0) {
    const agg = new Map<
      string,
      { shares: number; totalCost: number; lastPrice: number; account: AccountType }
    >();
    let skipped = 0;
    for (let r = headerIdx + 1; r < allRows.length; r++) {
      const cols = allRows[r];
      const rawSym = (cols[symCol] || "").replace(/[^A-Za-z0-9.-]/g, "").toUpperCase();
      const code = (cols[transCodeCol] || "").toUpperCase();
      if (!rawSym || rawSym.length > 10 || !["BUY", "SELL"].includes(code)) {
        skipped++;
        continue;
      }
      const qty = Math.abs(parseMoney(cols[qtyCol]));
      const px = Math.abs(parseMoney(cols[priceCol]));
      if (qty <= 0) {
        skipped++;
        continue;
      }
      const cur = agg.get(rawSym) ?? {
        shares: 0,
        totalCost: 0,
        lastPrice: px,
        account: inferAccountType(accountCol >= 0 ? cols[accountCol] : ""),
      };
      if (code === "BUY") {
        cur.shares += qty;
        cur.totalCost += qty * px;
      } else {
        const avg = cur.shares > 0 ? cur.totalCost / cur.shares : px;
        cur.shares = Math.max(cur.shares - qty, 0);
        cur.totalCost = cur.shares * avg;
      }
      if (px > 0) cur.lastPrice = px;
      agg.set(rawSym, cur);
    }

    const holdings: Holding[] = [];
    for (const [sym, data] of agg.entries()) {
      if (data.shares <= 0.0001) continue;
      const meta = getCatalogAsset(sym);
      const avgCost = data.totalCost > 0 ? data.totalCost / data.shares : data.lastPrice || meta.price;
      holdings.push({
        id: `imp-${sym}-${Date.now()}-${holdings.length}`,
        ticker: sym,
        name: meta.name,
        assetClass: meta.assetClass,
        accountType: data.account,
        shares: Math.round(data.shares * 10000) / 10000,
        costBasisPerShare: Math.round(avgCost * 100) / 100,
        currentPrice: data.lastPrice > 0 ? data.lastPrice : meta.price,
        targetWeight: 0,
        daysHeld: 365,
        zakatCategory: inferZakatCategory(meta.assetClass),
      });
    }
    return finalizeWeights(brokerage, holdings, skipped);
  }

  // Standard Positions CSV (Fidelity, Vanguard, Schwab, Robinhood Positions, E*TRADE, IBKR, Generic)
  const holdings: Holding[] = [];
  let skippedRows = 0;

  for (let r = headerIdx + 1; r < allRows.length; r++) {
    const cols = allRows[r];
    const rawSym = (cols[symCol] || "")
      .replace(/\*\*$/, "") // Fidelity money market suffix e.g. SPAXX**
      .replace(/[^A-Za-z0-9.-]/g, "")
      .toUpperCase();

    if (
      !rawSym ||
      rawSym.length > 10 ||
      rawSym === "TOTAL" ||
      rawSym === "CASH" ||
      rawSym.startsWith("ACCOUNT") ||
      rawSym.startsWith("PENDING")
    ) {
      skippedRows++;
      continue;
    }

    const shares = qtyCol >= 0 ? Math.abs(parseMoney(cols[qtyCol])) : 0;
    if (shares <= 0) {
      skippedRows++;
      continue;
    }

    const meta = getCatalogAsset(rawSym);
    const price = priceCol >= 0 && parseMoney(cols[priceCol]) > 0 ? parseMoney(cols[priceCol]) : meta.price;

    let costBasisPerShare = price;
    if (avgCostCol >= 0 && parseMoney(cols[avgCostCol]) > 0) {
      costBasisPerShare = parseMoney(cols[avgCostCol]);
    } else if (totalCostCol >= 0 && parseMoney(cols[totalCostCol]) > 0) {
      costBasisPerShare = parseMoney(cols[totalCostCol]) / shares;
    }

    const isMoneyMarket =
      rawSym === "SPAXX" || rawSym === "VMFXX" || rawSym === "SWVXX" || rawSym === "FDRXX";
    const assetClass: AssetClass = isMoneyMarket ? "Cash" : meta.assetClass;

    holdings.push({
      id: `imp-${rawSym}-${r}-${Date.now()}`,
      ticker: rawSym,
      name: (nameCol >= 0 && cols[nameCol]) || meta.name,
      assetClass,
      accountType: inferAccountType(accountCol >= 0 ? cols[accountCol] : ""),
      shares: Math.round(shares * 10000) / 10000,
      costBasisPerShare: Math.round(costBasisPerShare * 100) / 100,
      currentPrice: Math.round(price * 100) / 100,
      targetWeight: 0,
      daysHeld: 365,
      zakatCategory: inferZakatCategory(assetClass),
    });
  }

  if (holdings.length === 0) {
    throw new Error(`No valid holdings found in this ${brokerage} CSV.`);
  }

  return finalizeWeights(brokerage, holdings, skippedRows);
}

function finalizeWeights(
  brokerage: BrokerageFormat,
  holdings: Holding[],
  skippedRows: number
): BrokerageImportResult {
  const totalVal = holdings.reduce(
    (s, h) => s + h.shares * (h.currentPrice ?? h.costBasisPerShare),
    0
  );
  const weighted = holdings.map((h) => {
    const mv = h.shares * (h.currentPrice ?? h.costBasisPerShare);
    const w = totalVal > 0 ? Math.round((mv / totalVal) * 1000) / 10 : 0;
    return { ...h, targetWeight: w };
  });
  return { brokerage, holdings: weighted, skippedRows };
}
