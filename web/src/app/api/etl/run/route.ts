import {authorized,deny,handle,json} from "../../../../lib/http";
import {dispatch} from "../../../../lib/jobs";

export async function POST(request:Request){
  if(!authorized(request))return deny();
  const options=await request.json().catch(()=>null);
  if(!options||typeof options!=="object"||Array.isArray(options)||
    ("refresh_dividends" in options&&typeof options.refresh_dividends!=="boolean"))
    return json({detail:"Se espera refresh_dividends booleano."},422);
  return handle(()=>dispatch(options.refresh_dividends??false));
}
