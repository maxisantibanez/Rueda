import {createClient, type Client} from "@libsql/client";

let client: Client | undefined;

export function db() {
  if (client) return client;
  const {TURSO_DATABASE_URL: url,TURSO_AUTH_TOKEN: authToken,VERCEL} = process.env;
  if (url && authToken) {
    if (!/^(libsql|https):\/\//.test(url)) throw Error("URL de Turso no válida");
    client = createClient({url,authToken});
  } else {
    if (url || authToken || VERCEL) throw Error("Falta configuración de Turso");
    client = createClient({url:"file:../data/bolsa_santiago.db"});
  }
  return client;
}
