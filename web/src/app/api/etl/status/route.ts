import {handle} from "../../../../lib/http";
import {status} from "../../../../lib/jobs";

export function GET(request:Request){
  return handle(()=>status(new URL(request.url).searchParams.get("id")));
}
