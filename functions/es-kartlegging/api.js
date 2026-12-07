import { IDS } from './ids.js';
const STATUSES = new Set(['inbox','discuss','validate','selected','archived']);
const FIELDS="SELECT c.case_id,c.status,c.revision,c.updated_at,COALESCE(n.notes,'') AS notes,COALESCE(n.note_revision,0) AS note_revision,r.rating,COALESCE(r.rating_revision,0) AS rating_revision FROM es_kanban_status c LEFT JOIN es_case_notes n ON n.case_id=c.case_id LEFT JOIN es_case_ratings r ON r.case_id=c.case_id";
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, max-age=0','X-Content-Type-Options':'nosniff'}});
export async function onRequest({request,env}){
 try{
  if(request.method==='GET'){const {results}=await env.DB.prepare(FIELDS+' ORDER BY c.case_id').all();return json({cards:results});}
  if(request.method!=='PATCH')return json({error:'Metoden støttes ikke'},405);
  if(request.headers.get('Origin')&&request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Ugyldig opprinnelse'},403);
  if(!(request.headers.get('Content-Type')||'').startsWith('application/json'))return json({error:'Forventer JSON'},415);
  if(Number(request.headers.get('Content-Length'))>32000)return json({error:'For stor forespørsel'},413);
  const text=await request.text();if(text.length>32000)return json({error:'For stor forespørsel'},413);
  let b;try{b=JSON.parse(text);}catch{return json({error:'Ugyldig JSON'},400);}
  if(!b||!IDS.has(b.id))return json({error:'Ugyldig kort'},400);
  const isNote=Object.hasOwn(b,'notes'),isRating=Object.hasOwn(b,'rating');
  if([isNote,isRating,Object.hasOwn(b,'status')].filter(Boolean).length!==1)return json({error:'Endre notat, stjerner og status hver for seg'},400);
  let row;
  if(isRating){
   if((b.rating!==null&&(!Number.isInteger(b.rating)||b.rating<1||b.rating>5))||!Number.isSafeInteger(b.rating_revision)||b.rating_revision<0)return json({error:'Velg fra 1 til 5 stjerner'},400);
   row=await env.DB.prepare('UPDATE es_case_ratings SET rating=?1,rating_revision=rating_revision+1 WHERE case_id=?2 AND rating_revision=?3 RETURNING case_id').bind(b.rating,b.id,b.rating_revision).first();
  }else if(isNote){
   if(typeof b.notes!=='string'||b.notes.length>5000||!Number.isSafeInteger(b.note_revision)||b.note_revision<0)return json({error:'Notatet må være tekst på maks 5000 tegn med gyldig revisjon'},400);
   row=await env.DB.prepare('UPDATE es_case_notes SET notes=?1,note_revision=note_revision+1 WHERE case_id=?2 AND note_revision=?3 RETURNING case_id').bind(b.notes,b.id,b.note_revision).first();
  }else{
   if(!STATUSES.has(b.status)||!Number.isSafeInteger(b.revision)||b.revision<0)return json({error:'Ugyldig status eller revisjon'},400);
   row=await env.DB.prepare("UPDATE es_kanban_status SET status=?1,revision=revision+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE case_id=?2 AND revision=?3 RETURNING case_id").bind(b.status,b.id,b.revision).first();
  }
  const current=await env.DB.prepare(FIELDS+' WHERE c.case_id=?1').bind(b.id).first();
  if(row)return json({card:current});
  return json({error:isRating?'Stjernene ble endret av en annen bruker. Se den nye vurderingen og prøv igjen.':isNote?'Notatet ble endret av en annen bruker. Din tekst er beholdt.':'Kortet ble endret av en annen bruker. Prøv igjen.',card:current},409);
 }catch(e){console.error('ES Kanban:',e.message);return json({error:'Lagringen er utilgjengelig. Prøv igjen.'},503);}
}
