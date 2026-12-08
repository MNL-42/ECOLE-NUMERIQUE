import { db } from '../supabase.js';
import { S, schoolId, role } from '../auth.js';
import * as D from '../data.js';
import { html, ic, mount, toast, busy, formData, empty, skeleton, sheet, confirmBox } from '../ui.js';
import { friendly } from '../errors.js';
import { top } from '../layout.js';
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const admin=()=>role()==='school_admin';

export async function page(ctx){
  top({title:'Registre des élèves',back:'/accueil'});
  mount(ctx.el,html`<div class="page narrow">${skeleton(4)}</div>`);
  let classes=[];
  try{classes=admin()?await D.classes():await D.myClasses();}catch(e){return mount(ctx.el,html`<div class="page narrow">${empty('users','Registre indisponible',friendly(e))}</div>`);}
  if(!ctx.alive())return;
  if(!classes.length)return mount(ctx.el,html`<div class="page narrow">${empty('users','Aucune classe attribuée','L’administration doit créer une classe ou vous attribuer une classe.')}</div>`);
  let classId=classes[0].id,date=today(),students=[],marks=new Map();
  const load=async()=>{
    const [st,at]=await Promise.all([
      db.from('school_roster').select('*').eq('school_id',schoolId()).eq('class_id',classId).eq('active',true).order('full_name'),
      db.from('roster_attendance').select('*').eq('school_id',schoolId()).eq('class_id',classId).eq('attendance_date',date)
    ]);
    if(st.error)throw st.error;if(at.error)throw at.error;
    students=st.data||[];marks=new Map((at.data||[]).map(x=>[x.roster_student_id,x.status]));
  };
  const draw=()=>{
    const q=(ctx.el.querySelector('#search')?.value||'').trim().toLowerCase();
    const visible=students.filter(s=>s.full_name.toLowerCase().includes(q)||(s.matricule||'').toLowerCase().includes(q));
    const p=students.filter(s=>marks.get(s.id)==='present').length,a=students.filter(s=>marks.get(s.id)==='absent').length,l=students.filter(s=>marks.get(s.id)==='late').length;
    mount(ctx.el.querySelector('#register'),visible.length?html`<div class="grid c3"><div class="stat"><b>${p}</b><span>Présents</span></div><div class="stat"><b>${a}</b><span>Absents</span></div><div class="stat"><b>${l}</b><span>En retard</span></div></div>
      <div class="card pad0"><div class="list">${visible.map(s=>html`<div class="item"><span class="icobox s c-bl">${ic('user-round')}</span><span class="grow"><strong>${s.full_name}</strong><span>${s.matricule||'Sans matricule'}</span></span><select class="input" style="max-width:9rem" data-mark="${s.id}"><option value="">À marquer</option><option value="present" ${marks.get(s.id)==='present'?'selected':''}>Présent</option><option value="absent" ${marks.get(s.id)==='absent'?'selected':''}>Absent</option><option value="late" ${marks.get(s.id)==='late'?'selected':''}>En retard</option></select>${admin()?html`<button class="btn small icon" data-remove="${s.id}" aria-label="Désactiver cet élève">${ic('user-x')}</button>`:''}</div>`)}</div></div>`:empty('users',students.length?'Aucun résultat':'Aucun élève dans ce registre',students.length?'Essayez un autre nom ou matricule.':'L’administration peut ajouter les élèves sans leur créer de compte.'));
  };
  const refresh=async()=>{try{await load();draw();}catch(e){toast(friendly(e),'bad');}};
  mount(ctx.el,html`<div class="page">
    <div class="section-title"><div><h1>Registre des élèves</h1><p class="muted">Présences quotidiennes, sans compte individuel obligatoire.</p></div>${admin()?html`<button class="btn primary small" id="add">${ic('plus')}Ajouter un élève</button>`:''}</div>
    <div class="grid c2"><div class="field"><label for="class">Classe</label><select class="input" id="class">${classes.map(c=>html`<option value="${c.id}">${c.name}</option>`)}</select></div><div class="field"><label for="date">Date de l’appel</label><input class="input" id="date" type="date" value="${date}" max="${today()}"></div></div>
    <div class="toolbar row wrap"><input class="input grow" id="search" type="search" placeholder="Rechercher un élève…"><button class="btn" id="all">${ic('check-check')}Tous présents</button><button class="btn primary" id="save">${ic('save')}Enregistrer l’appel</button><button class="btn" id="csv">${ic('download')}Exporter CSV</button></div>
    <div id="register" class="col"></div></div>`);
  await refresh();
  ctx.el.querySelector('#class').addEventListener('change',e=>{classId=e.target.value;refresh();});
  ctx.el.querySelector('#date').addEventListener('change',e=>{date=e.target.value||today();refresh();});
  ctx.el.querySelector('#search').addEventListener('input',draw);
  ctx.el.querySelector('#register').addEventListener('change',e=>{const x=e.target.closest('[data-mark]');if(x){if(x.value)marks.set(x.dataset.mark,x.value);else marks.delete(x.dataset.mark);draw();}});
  ctx.el.querySelector('#all').addEventListener('click',()=>{students.forEach(s=>marks.set(s.id,'present'));draw();});
  ctx.el.querySelector('#save').addEventListener('click',async e=>{
    if(!students.length)return toast('Aucun élève à enregistrer.');
    if(students.some(s=>!marks.has(s.id)))return toast('Marquez chaque élève avant d’enregistrer.');
    const rows=students.map(s=>({school_id:schoolId(),class_id:classId,roster_student_id:s.id,attendance_date:date,status:marks.get(s.id),recorded_by:S.user.id}));
    await busy(e.currentTarget,async()=>{const {error}=await db.from('roster_attendance').upsert(rows,{onConflict:'roster_student_id,attendance_date'});if(error)return toast(friendly(error),'bad');toast('Appel enregistré dans Supabase.','ok');await refresh();});
  });
  ctx.el.querySelector('#register').addEventListener('click',async e=>{
    const b=e.target.closest('[data-remove]');if(!b)return;
    if(!await confirmBox({title:'Désactiver cet élève ?',text:'Il sera retiré des prochains appels, mais son historique sera conservé.',ok:'Désactiver',danger:true}))return;
    const {error}=await db.from('school_roster').update({active:false,updated_at:new Date().toISOString()}).eq('id',b.dataset.remove);
    if(error)return toast(friendly(error),'bad');await refresh();toast('Élève désactivé.','ok');
  });
  ctx.el.querySelector('#add')?.addEventListener('click',()=>addStudent(classId,async()=>{await refresh();}));
  ctx.el.querySelector('#csv').addEventListener('click',()=>{
    const rows=[['Nom','Matricule','Classe','Statut'],...students.map(s=>[s.full_name,s.matricule||'',classes.find(c=>c.id===classId)?.name||'',marks.get(s.id)||'Non marqué'])];
    const csv=rows.map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\n');
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));a.download='registre-presences-'+date+'.csv';a.click();URL.revokeObjectURL(a.href);
  });
}
function addStudent(classId,done){
  const s=sheet(html`<h2>Ajouter un élève au registre</h2><p class="muted small">Aucun compte ou e-mail n’est nécessaire.</p>
    <form class="form" id="roster-form"><div class="field"><label for="full_name">Nom complet</label><input class="input" id="full_name" name="full_name" required maxlength="140"></div>
    <div class="field"><label for="matricule">Matricule (facultatif)</label><input class="input" id="matricule" name="matricule" maxlength="60"></div>
    <div class="row wrap" style="justify-content:flex-end"><button type="button" class="btn" data-close>Annuler</button><button class="btn primary" type="submit">Ajouter au registre</button></div></form>`);
  const f=s.el.querySelector('#roster-form');s.el.addEventListener('click',e=>{if(e.target.closest('[data-close]'))s.close();});
  f.addEventListener('submit',async e=>{e.preventDefault();const d=formData(f);if((d.full_name||'').trim().length<2)return toast('Saisissez le nom complet.');
    await busy(f.querySelector('[type=submit]'),async()=>{const {error}=await db.from('school_roster').insert({school_id:schoolId(),class_id:classId,full_name:d.full_name.trim(),matricule:d.matricule.trim()||null,created_by:S.user.id});if(error)return toast(friendly(error),'bad');s.close();await done();toast('Élève ajouté sans compte individuel.','ok');});
  });
}
