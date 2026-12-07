'use strict';
const API='/es-kartlegging/api';
const columns=[['inbox','Idebank'],['discuss','Til diskusjon'],['validate','Undersøkes'],['selected','Valgt'],['archived','Lagt bort']];
let cases=[],states=new Map(),pending=new Set(),polling=false,epoch=0,lastSignature='',ready=false;
const noteDrafts=new Map();
let noteEditor=null;
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
function syncMessage(text,error=false){$('sync').textContent=text;$('sync').dataset.error=error;}
function render(){
 const q=$('search').value.trim().toLocaleLowerCase('nb');const grade=$('grade').value;const year=$('year').value;
 const visible=cases.filter(c=>(!year||c.year===year)&&(!grade||c.grade===grade)&&(!q||[c.name,c.problem,c.solution,c.assessment].join(' ').toLocaleLowerCase('nb').includes(q)));
 $('total').textContent=visible.length;
 $('caseCountLabel').textContent='av '+cases.length+' caser';
 const focus=document.activeElement?.dataset?.caseId;
 $('board').replaceChildren();
 for(const [status,title] of columns){
  const section=el('section',null,'column');section.dataset.status=status;
  const cards=visible.filter(c=>(states.get(c.id)?.status||'inbox')===status);
  const h=el('h2',title);h.append(el('span',String(cards.length),'count'));section.append(h);
  const container=el('div',null,'cards');
  for(const c of cards){
   const card=el('article',null,'card');card.dataset.id=c.id;card.draggable=ready&&!pending.has(c.id);card.setAttribute('aria-busy',pending.has(c.id));
   const badge=el('span',c.grade+' · '+(c.grade==='A'?'Prioriter':c.grade==='B'?'Avklar barriere':c.grade==='C'?'Lavere prioritet':'Uavklart'),'grade');badge.dataset.grade=c.grade;card.append(badge,el('span',c.year==='2026'?'2026':'Tidligere','year-badge'));
   card.onclick=e=>{if(!e.target.closest('button,select,label,a'))showDetail(c);};
   const heading=el('h3');const open=el('button',c.name,'open');open.onclick=()=>showDetail(c);heading.append(open);card.append(heading,el('p',c.problem));
   if(states.get(c.id)?.notes)card.append(el('small','✎ Felles notat','note-indicator'));
   const label=el('label','Status');const select=el('select');select.dataset.caseId=c.id;select.setAttribute('aria-label','Status for '+c.name);
   for(const [v,t] of columns){const o=el('option',t);o.value=v;select.append(o);}select.value=status;select.disabled=!ready||pending.has(c.id);
   select.onchange=()=>move(c.id,select.value);label.append(select);card.append(label);
   card.ondragstart=e=>{e.dataTransfer.setData('text/plain',c.id);e.dataTransfer.effectAllowed='move';};container.append(card);
  }
  section.ondragover=e=>e.preventDefault();section.ondrop=e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');if(cases.some(c=>c.id===id)&&ready&&!pending.has(id))move(id,status);};
  section.append(container);$('board').append(section);
 }
 if(focus){const s=[...document.querySelectorAll('select[data-case-id]')].find(s=>s.dataset.caseId===focus);s?.focus({preventScroll:true});}
}
function showDetail(c){
 const d=$('detailContent');d.replaceChildren(el('span',c.grade+' · '+c.source,'grade'),el('h2',c.name),el('p',c.year==='2026'?'2026 · Fra årets syretestrapporter':'Tidligere · Fra vurderingsdokumentet'));
 for(const [label,text] of [['Problem',c.problem],['Løsning',c.solution],['Vurdering',c.assessment]])d.append(el('h3',label),el('p',text));
 buildNoteEditor(c,d);
 if(c.reports?.length)d.append(el('h3','Årets rapporter'),el('p',c.reports.join(' · ')));
 if(c.url){
  const preview=el('button','Forhåndsvis originaloppføringen');
  preview.type='button';preview.setAttribute('aria-expanded','false');
  preview.onclick=()=>{
   const existing=d.querySelector('iframe');
   if(existing){existing.remove();preview.setAttribute('aria-expanded','false');return;}
   const frame=el('iframe');frame.title='Forhåndsvisning: '+c.name;frame.src=c.url;
   frame.referrerPolicy='no-referrer';frame.className='source-preview';
   d.append(frame);preview.setAttribute('aria-expanded','true');
  };
  d.append(preview);
 }
 $('detail').showModal();
}
function buildNoteEditor(c,container){
 const current=states.get(c.id),draft=noteDrafts.get(c.id);
 const section=el('section',null,'note-editor');
 const label=el('label','Felles notat');const input=el('textarea');
 input.id='caseNotes';input.maxLength=5000;input.rows=5;input.placeholder='Skriv vurderinger, spørsmål eller neste steg …';
 input.value=draft?draft.text:(current?.notes||'');label.htmlFor=input.id;label.append(input);
 const hint=el('p','Lagres for alle som bruker tavlen. Maks 5000 tegn.','note-hint');
 const message=el('p',null,'note-message');message.setAttribute('role','status');
 const save=el('button','Lagre notat');save.type='button';
 const conflict=el('div',null,'note-conflict');conflict.hidden=true;
 const remote=el('pre');const reload=el('button','Erstatt utkastet med felles notat');reload.type='button';
 conflict.append(el('p','Felles notat er endret. Sammenlign med teksten din før du fortsetter:'),remote,reload);
 section.append(label,hint,save,message,conflict);container.append(section);
 noteEditor={id:c.id,input,message,save,conflict,remote,saving:false,revision:draft?draft.revision:(current?.note_revision||0)};
 input.oninput=()=>{noteDrafts.set(c.id,{text:input.value,revision:noteEditor.revision});message.textContent='Ulagrede endringer';syncNoteEditor();};
 save.onclick=()=>saveNote(noteEditor);
 reload.onclick=()=>{const state=states.get(c.id);if(!state)return;noteDrafts.delete(c.id);input.value=state.notes||'';noteEditor.revision=state.note_revision||0;message.textContent='Felles notat hentet';syncNoteEditor();};
 syncNoteEditor();
}
function syncNoteEditor(){
 const editor=noteEditor;if(!editor)return;
 const current=states.get(editor.id);if(!current)return;
 const draft=noteDrafts.get(editor.id);
 if(!draft&&!editor.saving){editor.input.value=current.notes||'';editor.revision=current.note_revision||0;}
 const conflict=!!draft&&editor.revision!==(current.note_revision||0);
 editor.conflict.hidden=!conflict;editor.remote.textContent=current.notes||'(Tomt notat)';
 editor.input.disabled=editor.saving||!ready;
 editor.save.disabled=editor.saving||!ready||!draft||conflict;
 if(conflict)editor.message.textContent='Endret av en annen bruker. Din tekst er beholdt.';
}
async function saveNote(editor){
 if(editor.saving||!noteDrafts.has(editor.id))return;
 editor.saving=true;pending.add(editor.id);epoch++;syncNoteEditor();editor.message.textContent='Lagrer …';
 try{
  const res=await fetch(API,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:editor.id,notes:editor.input.value,note_revision:editor.revision}),signal:AbortSignal.timeout(10000)});
  const data=await res.json();if(data.card)states.set(editor.id,data.card);
  if(!res.ok)throw Error(data.error||'Kunne ikke lagre notatet. Prøv igjen.');
  noteDrafts.delete(editor.id);editor.revision=data.card.note_revision;editor.message.textContent='Notatet er lagret for alle';
 }catch(e){editor.message.textContent=e.name==='TimeoutError'?'Kunne ikke bekrefte lagring. Teksten din er beholdt.':e.message;}
 finally{editor.saving=false;pending.delete(editor.id);epoch++;lastSignature='';syncNoteEditor();await poll();}
}
async function poll(){
 if(polling||pending.size)return;polling=true;const startEpoch=epoch;
 try{
  const res=await fetch(API,{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!res.ok)throw Error();const data=await res.json();
  if(!Array.isArray(data.cards)||cases.some(c=>!data.cards.some(r=>r.case_id===c.id)))throw Error();
  if(startEpoch!==epoch||pending.size)return;
  const signature=JSON.stringify(data.cards);
  states=new Map(data.cards.map(c=>[c.case_id,c]));ready=true;
  if(signature!==lastSignature){lastSignature=signature;render();}
  syncNoteEditor();
  syncMessage('● Felles tavle · Synkronisert '+new Date().toLocaleTimeString('nb-NO'));
 }catch{syncMessage('Frakoblet · Prøver igjen automatisk',true);}finally{polling=false;}
}
async function move(id,status){
 if(pending.has(id)||!states.has(id))return;
 pending.add(id);epoch++;render();$('feedback').textContent='';
 try{
  const res=await fetch(API,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,status,revision:states.get(id).revision}),signal:AbortSignal.timeout(10000)});
  const data=await res.json();if(data.card)states.set(id,data.card);
  if(!res.ok)throw Error(data.error||'Kunne ikke lagre. Prøv igjen.');
  syncMessage('● Endringen er lagret for alle');
 }catch(e){$('feedback').textContent=e.name==='TimeoutError'?'Ukjent lagringsresultat. Henter felles status på nytt.':e.message;syncMessage('Endringen må kontrolleres',true);}
 finally{pending.delete(id);epoch++;lastSignature='';render();await poll();}
}
$('search').oninput=render;$('grade').onchange=render;$('year').onchange=render;
for(const [id,list] of [['boardView',false],['listView',true]])$(id).onclick=()=>{$('board').classList.toggle('list',list);$('boardView').setAttribute('aria-pressed',!list);$('listView').setAttribute('aria-pressed',list);};
$('closeDetail').onclick=()=>$('detail').close();
$('detail').addEventListener('click',e=>{
 const dialog=$('detail');
 if(e.target!==dialog)return;
 const bounds=dialog.getBoundingClientRect();
 if(e.clientX<bounds.left||e.clientX>bounds.right||e.clientY<bounds.top||e.clientY>bounds.bottom)dialog.close();
});
(async()=>{
 try{const res=await fetch('/es-kartlegging/cases.json');if(!res.ok)throw Error();cases=await res.json();render();await poll();setInterval(poll,2000);}
 catch{$('feedback').textContent='Kunne ikke hente idebanken. Last siden på nytt.';}
 try{const r=await fetch('/es-kartlegging/reports.json');if(!r.ok)throw Error();const reports=await r.json();$('reportCatalog').replaceChildren(el('p',reports.length+' rapportfiler fra årets syretester. Overlapp kobles til samme case.'));for(const r of reports)$('reportCatalog').append(el('div',r.file+(r.caseId?' · Koblet til case':' · Ikke sikkert koblet'),'report'));}
 catch{$('reportCatalog').textContent='Rapportoversikten oppdateres.';}
})();
