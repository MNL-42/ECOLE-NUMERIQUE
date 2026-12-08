import { db } from '../supabase.js';
import { S, schoolId, role } from '../auth.js';
import { html, ic, mount, toast, busy, formData, empty, skeleton, sheet, confirmBox } from '../ui.js';
import { friendly } from '../errors.js';
import { top } from '../layout.js';
import { togglePresentation } from '../display.js';

const staff=()=>role()==='school_admin';
const cats=[['journal','Journal scolaire'],['culture','Culture'],['sport','Sport'],['interview','Interview'],['annonce','Annonce'],['autre','Autre']];
const urlFor=p=>p?db.storage.from('radio-ombosco').getPublicUrl(p).data.publicUrl:'';

export async function list(ctx){
  top({title:'Radio DON BOSCO',right:html`<button class="btn ghost icon" id="radio-project" aria-label="Projeter la radio" title="Projeter sur grand écran">${ic('monitor')}</button>`});
  mount(ctx.el,html`<div class="page">${skeleton(3)}</div>`);
  let rows=[];
  const load=async()=>{const {data,error}=await db.from('radio_episodes').select('*') .eq('school_id',schoolId()).eq('published',true).order('created_at',{ascending:false}).limit(100);if(error)throw error;rows=data||[];};
  try{await load();}catch(e){return mount(ctx.el,html`<div class="page">${empty('radio','Radio indisponible',friendly(e))}</div>`);}
  if(!ctx.alive())return;
  mount(ctx.el,html`<div class="page">
    <div class="section-title"><div><h1>Radio DON BOSCO</h1><p class="muted">Le journal de l’école, les chroniques et les voix des élèves.</p></div>${staff()?html`<button class="btn primary small" id="add">${ic('plus')}Publier</button>`:''}</div>
    <div id="episodes" class="radio-wall" aria-live="polite"></div></div>`);
  const draw=()=>mount(ctx.el.querySelector('#episodes'),rows.length?html`<div class="grid auto" role="feed" aria-label="Publications de Radio DON BOSCO">${rows.map(r=>{const u=urlFor(r.media_path);return html`<article class="card col">
    <div class="row between"><span class="badge info">${cats.find(c=>c[0]===r.category)?.[1]||'Émission'}</span><span class="muted small">${new Date(r.created_at).toLocaleDateString('fr-FR')}</span></div>
    <h2 style="font-size:1.05rem">${r.title}</h2><p class="muted">${r.summary||''}</p>
    ${r.media_type==='audio'&&u?html`<audio controls preload="none" style="width:100%" src="${u}"></audio>`:''}
    ${r.image_path?html`<img src="${urlFor(r.image_path)}" alt="Illustration de ${r.title}" loading="lazy" style="width:100%;max-height:22rem;object-fit:cover;border-radius:var(--r-m)">`:''}
    ${r.media_type==='video'&&u?html`<video controls playsinline preload="metadata" style="width:100%;border-radius:var(--r-m)" src="${u}"></video>`:''}
    ${r.external_url?html`<a class="btn small" href="${r.external_url}" target="_blank" rel="noopener noreferrer">Ouvrir le média</a>`:''}
    ${staff()?html`<button class="btn small outline-danger" data-delete="${r.id}">${ic('trash-2')}Supprimer</button>`:''}
    </article>`;})}</div>`:'');
  draw();
  ctx.el.querySelector('#add')?.addEventListener('click',()=>addEpisode(async()=>{await load();draw();}));
  ctx.el.querySelector('#radio-project')?.addEventListener('click',()=>togglePresentation());
  const refreshTimer=setInterval(async()=>{if(!ctx.alive()){clearInterval(refreshTimer);return;}try{await load();draw();}catch{/* la dernière liste reste affichée */}},15000);
  ctx.el.querySelector('#episodes').addEventListener('click',async e=>{
    const b=e.target.closest('[data-delete]');if(!b)return;
    const r=rows.find(x=>x.id===b.dataset.delete);
    if(!await confirmBox({title:'Supprimer cette émission ?',text:'Le média sera aussi supprimé.',ok:'Supprimer',danger:true}))return;
    await busy(b,async()=>{try{if(r?.media_path||r?.image_path)await db.storage.from('radio-ombosco').remove([r.media_path,r.image_path].filter(Boolean));const {error}=await db.from('radio_episodes').delete().eq('id',r.id);if(error)throw error;await load();draw();toast('Publication supprimée.','ok');}catch(err){toast(friendly(err),'bad');}});
  });
}

function addEpisode(done){
  const s=sheet(html`<h2>Nouvelle émission</h2><form class="form" id="radio-form">
    <div class="field"><label for="title">Titre</label><input class="input" id="title" name="title" maxlength="160" required></div>
    <div class="field"><label for="summary">Présentation</label><textarea class="input" id="summary" name="summary" rows="3" maxlength="3000"></textarea></div>
    <div class="grid c2"><div class="field"><label for="category">Rubrique</label><select class="input" id="category" name="category">${cats.map(([v,l])=>html`<option value="${v}">${l}</option>`)}</select></div>
    <div class="field"><label for="kind">Format</label><select class="input" id="kind" name="kind"><option value="audio">Audio</option><option value="video">Vidéo</option><option value="article">Article</option></select></div></div>
    <div class="field" id="media-field"><label for="media">Fichier audio ou vidéo (50 Mo maximum)</label><input class="input" id="media" name="media" type="file" accept="audio/*,video/mp4,video/webm"></div>
    <div class="field"><label for="image">Image d’illustration (facultatif, 10 Mo maximum)</label><input class="input" id="image" name="image" type="file" accept="image/jpeg,image/png,image/webp"></div>
    <div class="field"><label for="url">Lien externe facultatif (https)</label><input class="input" id="url" name="url" type="url" placeholder="https://"></div>
    <div class="row wrap" style="justify-content:flex-end"><button class="btn" type="button" data-close>Annuler</button><button class="btn primary" type="submit">Publier</button></div>
  </form>`);
  const f=s.el.querySelector('#radio-form');
  f.elements.kind.addEventListener('change',()=>{s.el.querySelector('#media-field').hidden=f.elements.kind.value==='article';});
  s.el.addEventListener('click',e=>{if(e.target.closest('[data-close]'))s.close();});
  f.addEventListener('submit',async e=>{
    e.preventDefault();const d=formData(f),file=f.elements.media.files?.[0]||null,image=f.elements.image.files?.[0]||null;
    if(!d.title?.trim())return toast('Ajoutez un titre.');
    if(d.url&&!/^https:\/\//i.test(d.url))return toast('Le lien doit commencer par https://');
    if(d.kind!=='article'&&!file)return toast('Choisissez un fichier audio ou vidéo.');
    if(file&&file.size>50*1024*1024)return toast('Le fichier dépasse 50 Mo.');
    if(image&&image.size>10*1024*1024)return toast('L’image dépasse 10 Mo.');
    if(image&&!image.type.startsWith('image/'))return toast('Choisissez une image JPG, PNG ou WebP.');
    if(file&&d.kind==='audio'&&!file.type.startsWith('audio/'))return toast('Choisissez un fichier audio.');
    if(file&&d.kind==='video'&&!file.type.startsWith('video/'))return toast('Choisissez une vidéo.');
    await busy(f.querySelector('[type=submit]'),async()=>{
      let path=null,imagePath=null;
      try{
        const prefix=schoolId()+'/'+Date.now()+'-';
        if(file){const clean=file.name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]/g,'_').slice(-100);path=prefix+clean;const {error:up}=await db.storage.from('radio-ombosco').upload(path,file,{upsert:false,contentType:file.type});if(up)throw up;}
        if(image){const clean=image.name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]/g,'_').slice(-100);imagePath=prefix+'image-'+clean;const {error:up}=await db.storage.from('radio-ombosco').upload(imagePath,image,{upsert:false,contentType:image.type});if(up)throw up;}
        const {error}=await db.from('radio_episodes').insert({school_id:schoolId(),title:d.title.trim(),summary:(d.summary||'').trim(),category:d.category,media_type:d.kind,media_path:path,image_path:imagePath,external_url:d.url||null,published:true,author_id:S.user.id});
        if(error){await db.storage.from('radio-ombosco').remove([path,imagePath].filter(Boolean));throw error;}
        s.close();await done();toast('Émission publiée.','ok');
      }catch(err){if(path||imagePath)await db.storage.from('radio-ombosco').remove([path,imagePath].filter(Boolean));toast(friendly(err),'bad');}
    });
  });
}
