import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import path from "node:path";
import {json} from "./http";

const workflow="workflows/etl.yml";
const running={state:"running",message:"Actualizando datos"};
const idle={state:"idle",message:""};
const done={state:"done",message:"Actualización terminada"};
const local=globalThis as typeof globalThis & {ruedaJob?:typeof idle};

function github(){
  const {GITHUB_REPO:repo,GITHUB_TOKEN:token}=process.env;
  if(!token&&!process.env.VERCEL)return null;
  if(!token||!repo||!/^[-.\w]+\/[-.\w]+$/.test(repo))throw Error("Configura GitHub Actions");
  return async (endpoint:string,body?:object)=>{
    const response=await fetch(`https://api.github.com/repos/${repo}/actions/${endpoint}`,{
      method:body?"POST":"GET", cache:"no-store",signal:AbortSignal.timeout(12000),
      headers:{Authorization:`Bearer ${token}`,Accept:"application/vnd.github+json",
        "X-GitHub-Api-Version":"2026-03-10","Content-Type":"application/json"},
      body:body?JSON.stringify(body):undefined
    });
    if(!response.ok)throw Error(`GitHub ${response.status}`);
    return response.json();
  };
}

export async function status(id:string|null){
  const send=github();
  if(!send)return json(local.ruedaJob??idle);
  const run=id&&/^\d+$/.test(id)?await send(`runs/${id}`):
    (await send(`${workflow}/runs?branch=main&per_page=1`)).workflow_runs[0];
  if(!run)return json(id?running:idle);
  if(run.status!=="completed")return json(running);
  return json(run.conclusion==="success"?done:{state:"error",message:"Falló el ETL. Revisa GitHub Actions."});
}

export async function dispatch(force:boolean){
  const send=github();
  if(send){
    const result=await send(`${workflow}/dispatches`,{ref:"main",inputs:{refresh_dividends:force}});
    return json({...running,id:result.workflow_run_id},202);
  }
  if(local.ruedaJob?.state==="running")return json({detail:"Ya hay una actualización en curso."},409);
  const root=path.resolve(process.cwd(),"..");
  const venv=path.join(root,".venv",process.platform==="win32"?"Scripts/python.exe":"bin/python");
  const python=existsSync(venv)?venv:process.platform==="win32"?"python":"python3";
  const child=spawn(python,["etl.py",...(force?["--refresh-dividends"]:[])],{
    cwd:root,windowsHide:true,stdio:"inherit"
  });
  local.ruedaJob=running;
  const failed={state:"error",message:"Falló la actualización. Revisa la terminal y data/etl.log."};
  child.once("error",()=>{local.ruedaJob=failed});
  child.once("close",code=>{local.ruedaJob=code===0?done:failed});
  return json(running,202);
}
