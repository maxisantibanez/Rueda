import {authorized,handle} from "../../../lib/http";
import {listing} from "../../../lib/stocks";

export function GET(request:Request){
  return handle(()=>listing(authorized(request)));
}
