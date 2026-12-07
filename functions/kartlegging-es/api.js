import { IDS } from './ids.js';
const STATUSES = new Set(['inbox','discuss','validate','selected','archived']);
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, max-age=0','X-Content-Type-Options':'nosniff'}});
export async function onRequest({request,env}){
 try{
  if(request.method==='GET'){const {results}=await env.DB.prepare('SELECT case_id,status,revision,updated_at FROM es_kanban_status ORDER BY case_id').all();return json({cards:results});}
  if(request.method!=='PATCH')return json({error:'Metoden støttes ikke'},405);
  if(request.headers.get('Origin')&&request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Ugyldig opprinnelse'},403);
  if(!(request.headers.get('Content-Type')||'').startsWith('application/json'))return json({error:'Forventer JSON'},415);
  if(Number(request.headers.get('Content-Length'))>1024)return json({error:'For stor forespørsel'},413);
  const text=await request.text();if(text.length>1024)return json({error:'For stor forespørsel'},413);
  let b;try{b=JSON.parse(text);}catch{return json({error:'Ugyldig JSON'},400);}
  if(!b||!IDS.has(b.id)||!STATUSES.has(b.status)||!Number.isSafeInteger(b.revision)||b.revision<0)return json({error:'Ugyldig kort, status eller revisjon'},400);
  const row=await env.DB.prepare("UPDATE es_kanban_status SET status=?1,revision=revision+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE case_id=?2 AND revision=?3 RETURNING case_id,status,revision,updated_at").bind(b.status,b.id,b.revision).first();
  if(row)return json({card:row});
  const current=await env.DB.prepare('SELECT case_id,status,revision,updated_at FROM es_kanban_status WHERE case_id=?1').bind(b.id).first();
  return json({error:'Kortet ble endret av en annen bruker. Prøv igjen.',card:current},409);
 }catch(e){console.error('ES Kanban:',e.message);return json({error:'Lagringen er utilgjengelig. Prøv igjen.'},503);}
}
