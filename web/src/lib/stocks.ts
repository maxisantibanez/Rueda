import type {Row} from "@libsql/client";
import {db} from "./db";
import {json} from "./http";

const latest="(SELECT max(captured) FROM published)";
const runSql=`SELECT * FROM runs WHERE captured=${latest}`;
const missing=()=>json({detail:"No hay datos publicados. Ejecuta el ETL o la migración."},503);
function query(admin:boolean,detail=false){
  return `SELECT m.*, c.sector,c.nemo,c.es_banco,c.es_holding,s.currency,
    ${admin?"coalesce(n.tracking,'Sin revisar')":"'Sin revisar'"} AS tracking,
    ${detail?(admin?"coalesce(n.body,'')":"''"):`(
      SELECT json_group_array(close_clp) FROM (
        SELECT close_clp FROM prices p WHERE p.ticker=m.ticker AND p.day<=m.price_date
          AND p.close_clp>0 AND p.close_clp<=${Number.MAX_VALUE}
        ORDER BY day DESC LIMIT 30
      )
    )`} AS ${detail?"body":"closes"}
    FROM metrics m JOIN companies c USING(ticker)
    LEFT JOIN snapshots s USING(ticker,captured)
    ${admin?"LEFT JOIN notes n USING(ticker)":""}
    WHERE m.captured=${latest} ${detail?"AND m.ticker=?":"ORDER BY m.score_total DESC,m.ticker"}`;
}

function parsed(r:Row,admin:boolean){
  const {sources,score_parts,trend,alerts,data_alerts,financial_alerts,closes,...rest}=r;
  const today=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Santiago"});
  const inputs=JSON.parse(String(sources??"{}"));
  return {...rest,liquidity:inputs.liquidity??null,price_observation:inputs.price_observation??null,
    has_ex_dividends:!!inputs.yahoo_ex_dividends?.length,
    locked:!admin,es_banco:!!r.es_banco,es_holding:!!r.es_holding,
    elegible_ranking:!!r.elegible_ranking,
    balance_age_days:r.balance_date?(Date.parse(today)-Date.parse(String(r.balance_date)))/86400000:null,
    alerts:JSON.parse(String(alerts)),data_alerts:JSON.parse(String(data_alerts??alerts)),
    financial_alerts:JSON.parse(String(financial_alerts??"[]")),
    ...(closes!=null?{closes:JSON.parse(String(closes)).reverse()}:{})
  };
}

export async function listing(admin:boolean){
  const [runs,stocks]=await db().batch([runSql,query(admin)],"read");
  const run=runs.rows[0];
  if(!run)return missing();
  return json({run,stocks:stocks.rows.map(row=>parsed(row,admin))});
}

const ratios=["pe","pb","ps","ev_ebitda","roe","dividend_yield_ttm_pct","leverage"];
function median(rows:Row[],key:string){
  const values=rows.flatMap(r=>r[key]==null?[]:[Number(r[key])]).sort((a,b)=>a-b);
  const n=values.length;
  return n?(values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2:null;
}

export async function detail(ticker:string,admin:boolean){
  const only=(sql:string)=>({sql,args:[ticker]});
  const [runs,stocks,prices,flows,payments,sector]=await db().batch([
    runSql,only(query(admin,true)),
    only(`SELECT day,close_clp FROM prices JOIN metrics m USING(ticker)
      WHERE m.captured=${latest} AND m.ticker=? AND day BETWEEN date(m.price_date,'-5 years') AND m.price_date
        AND close_clp>0 AND close_clp<=${Number.MAX_VALUE} ORDER BY day`),
    only(`SELECT period,clp FROM facts WHERE captured=${latest} AND ticker=? AND field='Free Cash Flow'`),
    only(`SELECT payment,amount,symbol,description FROM dividends d JOIN metrics m USING(ticker)
      WHERE m.captured=${latest} AND m.ticker=? AND d.fetched=m.dividend_capture ORDER BY payment DESC`),
    only(`SELECT ${ratios.join(",")} FROM metrics JOIN companies USING(ticker)
      WHERE captured=${latest} AND elegible_ranking=1 AND sector=(SELECT sector FROM companies WHERE ticker=?)`)
  ],"read");
  if(!runs.rows.length)return missing();
  const row=stocks.rows[0];
  if(!row)return json({detail:"Acción no encontrada."},404);
  const fcf=new Map(flows.rows.map(r=>[r.period,r.clp]));
  const quarters=JSON.parse(String(row.trend??"[]")).slice(0,5).reverse();
  return json({...parsed(row,admin),run:runs.rows[0],prices:prices.rows,dividends:payments.rows,
    sector_count:sector.rows.length,medians:Object.fromEntries(ratios.map(k=>[k,median(sector.rows,k)])),
    sources:JSON.parse(String(row.sources??"{}")),score_parts:JSON.parse(String(row.score_parts??"{}")),
    trend:quarters.map((q:{date:string})=>({...q,fcf:fcf.get(q.date)??null}))
  });
}
