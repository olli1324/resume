const fs=require('fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const folder='public/es-kartlegging/',html=fs.readFileSync(folder+'index.html','utf8'),source=fs.readFileSync(folder+'app.compat.js','utf8');
const cases=JSON.parse(fs.readFileSync(folder+'cases.json'));
const rows=cases.map(c=>({case_id:c.id,status:'inbox',revision:0,notes:'',note_revision:0,rating:null,rating_revision:0,personal_ratings:[]}));
rows[0].rating=4;rows[0].notes='Eksisterende felles notat';const participants=[];
const tick=()=>new Promise(r=>setImmediate(r));const flush=async()=>{await tick();await tick();await tick();};
function view(){
 const dom=new JSDOM(html,{url:'https://olivere.no/es-kartlegging/',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;let refresh;
 w.setInterval=fn=>{refresh=fn;};w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 w.fetch=async(url,options={})=>{
  let data,ok=true;
  if(url.endsWith('cases.json'))data=cases;else if(url.endsWith('reports.json'))data=[];
  else if(options.method==='POST'){
   const b=JSON.parse(options.body),key=b.name.trim().replace(/\s+/g,' ').toLowerCase();let p=participants.find(p=>p.name.toLowerCase()===key);
   if(!p){p={id:'person-'+participants.length,name:b.name.trim().replace(/\s+/g,' ')};participants.push(p);}data={participant:p};
  }else if(options.method==='PATCH'){
   const b=JSON.parse(options.body),row=rows.find(r=>r.case_id===b.id);assert(b.participant_id);
   let vote=row.personal_ratings.find(r=>r.participant_id===b.participant_id);assert.equal(b.rating_revision,vote?vote.rating_revision:0);
   if(!vote){vote={participant_id:b.participant_id,name:participants.find(p=>p.id===b.participant_id).name,rating_revision:0};row.personal_ratings.push(vote);}
   vote.rating=b.rating;vote.rating_revision++;data={card:row};
  }else data={cards:rows,participants};
  return{ok,json:async()=>JSON.parse(JSON.stringify(data))};
 };
 w.eval(source);return{dom,w,refresh:()=>refresh()};
}
async function register(v,name){v.w.document.querySelector('#participantName').value=name;v.w.document.querySelector('#participantForm').dispatchEvent(new v.w.Event('submit',{bubbles:true,cancelable:true}));await flush();}
async function vote(v,value){v.w.document.querySelector('.card [data-rating-value="'+value+'"]').click();await flush();}
const views=[];
(async()=>{
 const a=view();views.push(a);await flush();assert(a.w.document.querySelector('.card .star').disabled);
 await register(a,'Test Alfa');assert.equal(a.w.document.querySelector('#currentParticipant').textContent,'Test Alfa');await vote(a,2);
 const b=view();views.push(b);await flush();await register(b,'Test Beta');await vote(b,5);await a.refresh();
 assert.equal(a.w.document.querySelector('.card').querySelectorAll('.star.filled').length,2);
 assert.equal(b.w.document.querySelector('.card').querySelectorAll('.star.filled').length,5);
 const summary=a.w.document.querySelector('.ratings-summary').textContent;assert(summary.includes('Test Alfa'));assert(summary.includes('Test Beta'));assert(summary.includes('Snitt 3,5'));assert(summary.includes('Tidligere fellesvurdering'));
 assert.equal(rows[0].rating,4);assert.equal(rows[0].notes,'Eksisterende felles notat');
 a.w.document.querySelector('.card .open').click();const input=a.w.document.querySelector('textarea');input.value='Mitt ul­agrede utkast';input.dispatchEvent(new a.w.Event('input'));await vote(b,4);await a.refresh();assert.equal(input.value,'Mitt ul­agrede utkast');
 a.w.document.querySelector('#closeDetail').click();const filter=a.w.document.querySelector('#rating');filter.value='2';filter.dispatchEvent(new a.w.Event('change'));assert.equal(a.w.document.querySelectorAll('.card').length,1);
 const c=view();views.push(c);await flush();await register(c,'  test alfa  ');assert.equal(participants.length,2);assert.equal(c.w.localStorage.getItem('esParticipantId'),a.w.localStorage.getItem('esParticipantId'));assert.equal(c.w.document.querySelector('.card').querySelectorAll('.star.filled').length,2);
 a.w.document.querySelector('.card .open').click();a.w.document.querySelector('#detail .clear-rating').click();await flush();await b.refresh();assert.equal(rows[0].personal_ratings.find(r=>r.participant_id==='person-1').rating,4);
 assert.equal(rows[0].rating,4);assert.equal(rows[0].notes,'Eksisterende felles notat');
 // Sort uses individual averages, ignores cleared/legacy votes and updates on shared refresh.
 rows[0].personal_ratings=[{participant_id:'person-0',name:'Test Alfa',rating:5},{participant_id:'person-1',name:'Test Beta',rating:1}];
 rows[1].personal_ratings=[{participant_id:'person-0',name:'Test Alfa',rating:4}];
 rows[2].rating=5;rows[2].personal_ratings=[{participant_id:'person-0',name:'Test Alfa',rating:null}];
 await b.refresh();
 const ids=()=>[...b.w.document.querySelectorAll('.card')].map(n=>n.dataset.id);
 assert.deepEqual(ids().slice(0,2),[cases[1].id,cases[0].id]);
 const sort=b.w.document.querySelector('#sort');sort.value='original';sort.dispatchEvent(new b.w.Event('change'));
 assert.deepEqual(ids().slice(0,3),cases.slice(0,3).map(c=>c.id));
 rows[0].status='selected';await b.refresh();sort.value='average';sort.dispatchEvent(new b.w.Event('change'));
 b.w.document.querySelector('#listView').click();
 assert.deepEqual(ids().slice(0,2),[cases[1].id,cases[0].id]);
 assert.equal(b.w.document.querySelectorAll('.column').length,1);
 assert.equal(b.w.document.querySelector('.card[data-id="'+cases[0].id+'"] select').value,'selected');
 rows[0].personal_ratings[1].rating=5;await b.refresh();assert.equal(ids()[0],cases[0].id);
 console.log('PASS: average sorting, unrated/cleared and legacy votes, original order, global overview across statuses, automatic reordering after shared updates');
 console.log('PASS: name form, name remembered/reused across devices, two users see independent ratings and average, personal filters, own clear only, legacy ratings and note drafts preserved');
 for(const v of views)v.dom.window.close();
})().catch(e=>{console.error(e);for(const v of views)v.dom.window.close();process.exitCode=1;});
