import {authorized,handle,symbol,type TickerContext} from "../../../../lib/http";
import {detail} from "../../../../lib/stocks";

export function GET(request:Request,context:TickerContext){
  return handle(async()=>detail(symbol((await context.params).ticker),authorized(request)));
}
