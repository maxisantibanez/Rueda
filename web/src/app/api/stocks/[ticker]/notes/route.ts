import {db} from "../../../../../lib/db";
import {authorized,deny,handle,json,symbol,type TickerContext} from "../../../../../lib/http";

export async function PUT(request:Request,context:TickerContext){
  if(!authorized(request))return deny();
  const note=await request.json().catch(()=>null);
  if(typeof note?.body!=="string"||note.body.length>100000||
    !["Sin revisar","En estudio","Watchlist","Descartada"].includes(note.tracking))
    return json({detail:"Texto o estado de seguimiento no válido."},422);
  const ticker=symbol((await context.params).ticker);
  return handle(async()=>{
    const result=await db().execute({
      sql:`INSERT INTO notes(ticker,body,tracking,updated)
           SELECT ticker,?,?,? FROM companies WHERE ticker=?
           ON CONFLICT(ticker) DO UPDATE SET body=excluded.body,tracking=excluded.tracking,updated=excluded.updated`,
      args:[note.body,note.tracking,new Date().toISOString(),ticker]
    });
    return result.rowsAffected?json({body:note.body,tracking:note.tracking}):json({detail:"Acción no encontrada."},404);
  });
}
