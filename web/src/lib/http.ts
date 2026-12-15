import { createHash,timingSafeEqual } from "node:crypto";

export type TickerContext = {params:Promise<{ticker:string}>};
export const symbol = (ticker:string)=>ticker.toUpperCase().replace(/\.SN$/,"")+".SN";

export function authorized(request:Request){
  const pin=process.env.RUEDA_ADMIN_PIN;
  if(!pin) return !process.env.VERCEL;
  const hash=(text:string)=>createHash("sha256").update(text).digest();
  return timingSafeEqual(hash(request.headers.get("x-rueda-pin")||""),hash(pin));
}

export function json(value:unknown,status=200) {
  return Response.json(value,{status,headers:{"Cache-Control":"private, no-store"}});
}

export function deny(){
  return process.env.RUEDA_ADMIN_PIN?json({detail:"PIN requerido o incorrecto."},401)
    :json({detail:"Configura RUEDA_ADMIN_PIN en Vercel para habilitar la administración."},503);
}

export async function handle(action:()=>Promise<Response>){
  try{return await action()}
  catch(error){
    console.error("Rueda:",error instanceof Error?error.name:"Error");
    return json({detail:"No se pudo completar la operación. Revisa la configuración y los registros del servidor."},503)
  }
}
