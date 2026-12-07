import { IDS } from './ids.js';
import { SCHEMA } from './schema.js';
const STATUSES = new Set(['inbox','discuss','validate','selected','archived']);
// The old shared rating remains read-only so existing evaluations are preserved.
const FIELDS="SELECT c.case_id,c.status,c.revision,c.updated_at,COALESCE(n.notes,'') AS notes,COALESCE(n.note_revision,0) AS note_revision,r.rating,COALESCE(r.rating_revision,0) AS rating_revision FROM es_kanban_status c LEFT JOIN es_case_notes n ON n.case_id=c.case_id LEFT JOIN es_case_ratings r ON r.case_id=c.case_id";
const RATINGS='SELECT r.case_id,r.participant_id,p.name,r.rating,r.rating_revision FROM es_individual_ratings r JOIN es_participants p ON p.id=r.participant_id';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, max-age=0','X-Content-Type-Options':'nosniff'}});
let schemaPromise;
async function ensureSchema(db){
 if(!schemaPromise)schemaPromise=db.batch(SCHEMA.map(sql=>db.prepare(sql))).catch(error=>{schemaPromise=null;throw error;});
 await schemaPromise;
}
async function writeAndBump(db,statement){
 const [result]=await db.batch([statement,db.prepare('UPDATE es_board_version SET version=version+1 WHERE singleton=1')]);
 return result.results[0];
}
async function getBoard(request,db){
 // One indexed row read instead of scanning every card and every rating on each poll.
 const {version}=await db.prepare('SELECT version FROM es_board_version WHERE singleton=1').first();
 const etag='"es-board-'+version+'"';
 if(request.headers.get('If-None-Match')===etag)return new Response(null,{status:304,headers:{'ETag':etag,'Cache-Control':'no-store'}});
 let cache,key;
 try{
  cache=caches.default;key=new Request(new URL('/es-kartlegging/snapshot-v1/'+version,request.url).toString());
  const hit=await cache.match(key);
  if(hit)return new Response(hit.body,{headers:{'Content-Type':'application/json','Cache-Control':'no-store','ETag':etag,'X-Content-Type-Options':'nosniff'}});
 }catch{cache=null;}
 const cards=await readCards(db);
 const {results:participants}=await db.prepare('SELECT id,name FROM es_participants ORDER BY name_key,id').all();
 const data={cards,participants};
 if(cache){try{await cache.put(key,Response.json(data,{headers:{'Cache-Control':'public, max-age=600'}}));}catch{}}
 return Response.json(data,{headers:{'Content-Type':'application/json','Cache-Control':'no-store','ETag':etag,'X-Content-Type-Options':'nosniff'}});
}
async function readCards(db,id){
 const cards=db.prepare(FIELDS+(id?' WHERE c.case_id=?1':' ORDER BY c.case_id'));
 const ratings=db.prepare(RATINGS+(id?' WHERE r.case_id=?1':'')+' ORDER BY p.name_key,p.id');
 const results=await db.batch([id?cards.bind(id):cards,id?ratings.bind(id):ratings]);
 const byCase=new Map();
 for(const row of results[1].results){if(!byCase.has(row.case_id))byCase.set(row.case_id,[]);byCase.get(row.case_id).push(row);}
 return results[0].results.map(c=>({...c,personal_ratings:byCase.get(c.case_id)||[]}));
}
export async function onRequest({request,env}){
 try{
  await ensureSchema(env.DB);
  if(request.method==='GET')return await getBoard(request,env.DB);
  if(!['PATCH','POST'].includes(request.method))return json({error:'Metoden støttes ikke'},405);
  if(request.headers.get('Origin')&&request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Ugyldig opprinnelse'},403);
  if(!(request.headers.get('Content-Type')||'').startsWith('application/json'))return json({error:'Forventer JSON'},415);
  if(Number(request.headers.get('Content-Length'))>32000)return json({error:'For stor forespørsel'},413);
  const text=await request.text();if(text.length>32000)return json({error:'For stor forespørsel'},413);
  let b;try{b=JSON.parse(text);}catch{return json({error:'Ugyldig JSON'},400);}
  if(request.method==='POST'){
   if(!b||typeof b.name!=='string'||/[\u0000-\u001f\u007f]/u.test(b.name))return json({error:'Skriv et gyldig navn'},400);
   const name=b.name.normalize('NFKC').trim().replace(/\s+/g,' ');
   if(name.length<2||name.length>60)return json({error:'Navnet må ha mellom 2 og 60 tegn'},400);
   const key=name.toLocaleLowerCase('nb-NO');
   const existing=await env.DB.prepare('SELECT id,name FROM es_participants WHERE name_key=?1').bind(key).first();
   if(existing)return json({participant:existing});
   await writeAndBump(env.DB,env.DB.prepare('INSERT INTO es_participants(id,name,name_key) VALUES (?1,?2,?3) ON CONFLICT(name_key) DO NOTHING RETURNING id').bind(crypto.randomUUID(),name,key));
   const participant=await env.DB.prepare('SELECT id,name FROM es_participants WHERE name_key=?1').bind(key).first();
   return json({participant});
  }
  if(!b||!IDS.has(b.id))return json({error:'Ugyldig kort'},400);
  const isNote=Object.hasOwn(b,'notes'),isRating=Object.hasOwn(b,'rating');
  if([isNote,isRating,Object.hasOwn(b,'status')].filter(Boolean).length!==1)return json({error:'Endre notat, stjerner og status hver for seg'},400);
  let statement;
  if(isRating){
   if((b.rating!==null&&(!Number.isInteger(b.rating)||b.rating<1||b.rating>5))||!Number.isSafeInteger(b.rating_revision)||b.rating_revision<0)return json({error:'Velg fra 1 til 5 stjerner'},400);
   if(typeof b.participant_id!=='string'||!/^[0-9a-f-]{36}$/i.test(b.participant_id)||!await env.DB.prepare('SELECT id FROM es_participants WHERE id=?1').bind(b.participant_id).first())return json({error:'Velg navnet ditt øverst før du gir stjerner. Oppdater siden hvis navnefeltet mangler.'},400);
   if(b.rating_revision===0){
    statement=env.DB.prepare('INSERT INTO es_individual_ratings(case_id,participant_id,rating,rating_revision) VALUES (?1,?2,?3,1) ON CONFLICT(case_id,participant_id) DO NOTHING RETURNING case_id').bind(b.id,b.participant_id,b.rating);
   }else{
    statement=env.DB.prepare('UPDATE es_individual_ratings SET rating=?1,rating_revision=rating_revision+1 WHERE case_id=?2 AND participant_id=?3 AND rating_revision=?4 RETURNING case_id').bind(b.rating,b.id,b.participant_id,b.rating_revision);
   }
  }else if(isNote){
   if(typeof b.notes!=='string'||b.notes.length>5000||!Number.isSafeInteger(b.note_revision)||b.note_revision<0)return json({error:'Notatet må være tekst på maks 5000 tegn med gyldig revisjon'},400);
   statement=env.DB.prepare('UPDATE es_case_notes SET notes=?1,note_revision=note_revision+1 WHERE case_id=?2 AND note_revision=?3 RETURNING case_id').bind(b.notes,b.id,b.note_revision);
  }else{
   if(!STATUSES.has(b.status)||!Number.isSafeInteger(b.revision)||b.revision<0)return json({error:'Ugyldig status eller revisjon'},400);
   statement=env.DB.prepare("UPDATE es_kanban_status SET status=?1,revision=revision+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE case_id=?2 AND revision=?3 RETURNING case_id").bind(b.status,b.id,b.revision);
  }
  const row=await writeAndBump(env.DB,statement);
  const [current]=await readCards(env.DB,b.id);
  if(row)return json({card:current});
  return json({error:isRating?'Din vurdering ble endret i en annen fane. Se den nye vurderingen og prøv igjen.':isNote?'Notatet ble endret av en annen bruker. Din tekst er beholdt.':'Kortet ble endret av en annen bruker. Prøv igjen.',card:current},409);
 }catch(e){
  console.error('ES Kanban:',e.message);
  const quota=/daily.*(?:read|row)|free tier.*limit|exceeded.*(?:read|row)/i.test(e.message);
  return json({error:quota?'Cloudflares gratis dagskvote er brukt opp. Lagring er midlertidig stengt til kvoten nullstilles kl. 01.00 norsk vintertid, eller abonnementet oppgraderes.':'Lagringen er utilgjengelig. Prøv igjen.',code:quota?'D1_DAILY_LIMIT':'STORAGE_UNAVAILABLE'},503);
 }
}
