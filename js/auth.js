// Session, profil et appartenance aux établissements.
import { db, rpc } from './supabase.js';
import { CONFIG } from '../config.js';
import * as local from './offline.js';
import { signedUrl } from './files.js';

export const S = {
  user: null, profile: null, members: [], current: null, isSuper: false, mode: null,
  avatar: '', recovery: false, ready: false,
};
const subs = new Set();
export const onChange = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const emit = () => subs.forEach((fn) => fn(S));

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* stockage indisponible */ } },
};
export { store };

export const role = () => (S.mode === 'super' ? 'super' : S.current?.role || null);
export const school = () => S.current?.schools || null;
export const schoolId = () => S.current?.school_id || null;
export const active = () => S.members.filter((m) => m.status === 'active');
export const waiting = () => S.members.filter((m) => m.status === 'pending');
export const origin = () => location.origin + location.pathname;

export async function loadContext() {
  const user = S.user; if (!user) return;
  local.setOwner(user.id);
  const uid = user.id;
  const [profile, members, adminRow] = await Promise.all([
    local.cached('ctx:profile', () => db.from('profiles').select('*').eq('id', uid).maybeSingle()),
    local.cached('ctx:members', () => db.from('school_members').select('*, schools(*)').eq('user_id', uid).eq('school_id', CONFIG.schoolId).order('created_at')),
    local.cached('ctx:super', () => db.from('platform_admins').select('user_id').eq('user_id', uid).maybeSingle()),
  ]);
  S.profile = profile || { id: uid, full_name: user.user_metadata?.full_name || '' };
  S.members = (members || []).map((m) => ({ ...m, schools: m.schools ? { ...m.schools, name: CONFIG.schoolName, city: CONFIG.schoolCity } : m.schools }));
  S.isSuper = false;
  const pick = () => {
    const wanted = store.get(`en.m.${uid}`) || store.get('en.ecole');
    const act = S.members.filter((m) => m.status === 'active');
    S.current = act.find((m) => m.id === wanted || m.school_id === wanted) || act.find((m) => m.schools?.status === 'active') || act[0] || null;
    const modeWanted = store.get(`en.mode.${uid}`);
    S.mode = S.isSuper && (modeWanted === 'super' || !S.current) ? 'super' : null;
  };
  pick();
  await applyIntent();
  pick();
  await loadAvatar();
  emit();
}

async function applyIntent() {
  let intent = null;
  try { intent = JSON.parse(store.get('en.intent') || 'null'); } catch { /* ignoré */ }
  if (!intent || !S.user) return;
  if (intent.newSchool === true) return;
  store.set('en.intent', null);
  if (intent.newSchool) {
    try { await rpc('request_school', { school_name: intent.newSchool.name, school_city: intent.newSchool.city || '' }); const { data } = await db.from('school_members').select('*, schools(*)').eq('user_id', S.user.id).eq('school_id', CONFIG.schoolId).order('created_at'); S.members = (data || S.members).map((m) => ({ ...m, schools: m.schools ? { ...m.schools, name: CONFIG.schoolName, city: CONFIG.schoolCity } : m.schools })); } catch { /* repris depuis l'écran « Inscrire mon établissement » */ }
    return;
  }
  if (intent.school !== CONFIG.schoolId) { store.set('en.intent', null); return; }
  if (S.members.some((m) => m.school_id === intent.school)) return;
  try {
    await db.from('school_members').insert({ school_id: intent.school, user_id: S.user.id, role: intent.role, status: intent.role === 'teacher' ? 'pending' : 'active' }).then(({ error }) => { if (error) throw error; });
    const { data } = await db.from('school_members').select('*, schools(*)').eq('user_id', S.user.id).eq('school_id', CONFIG.schoolId).order('created_at');
    S.members = (data || S.members).map((m) => ({ ...m, schools: m.schools ? { ...m.schools, name: CONFIG.schoolName, city: CONFIG.schoolCity } : m.schools }));
  } catch { /* la personne pourra refaire sa demande depuis l'écran « Rejoindre » */ }
}

export async function loadAvatar() {
  S.avatar = '';
  const p = S.profile?.avatar_path; if (!p) return;
  try { S.avatar = await signedUrl(p, 3600 * 6); } catch { /* initiales affichées */ }
}

export async function refreshProfile() {
  const { data } = await db.from('profiles').select('*').eq('id', S.user.id).maybeSingle();
  if (data) S.profile = data;
  await loadAvatar(); emit();
}
export async function refreshMembers() {
  const { data } = await db.from('school_members').select('*, schools(*)').eq('user_id', S.user.id).eq('school_id', CONFIG.schoolId).order('created_at');
  S.members = (data || []).map((m) => ({ ...m, schools: m.schools ? { ...m.schools, name: CONFIG.schoolName, city: CONFIG.schoolCity } : m.schools }));
  if (S.current) S.current = S.members.find((m) => m.id === S.current.id && m.status === 'active') || S.members.find((m) => m.status === 'active') || null;
  emit();
}

export function switchSchool(memberId) {
  const m = S.members.find((x) => x.id === memberId && x.status === 'active'); if (!m) return;
  S.current = m; S.mode = null;
  store.set(`en.m.${S.user.id}`, m.id); store.set(`en.mode.${S.user.id}`, null);
  emit();
}
export function switchMode(mode) {
  S.mode = mode === 'super' && S.isSuper ? 'super' : null;
  store.set(`en.mode.${S.user.id}`, S.mode);
  emit();
}

// ---------- Actions de compte ----------
const internalEmail = (handle) => `${String(handle).trim().toLowerCase()}@accounts.ecole-numerique.invalid`;

export async function signIn(identifier, password) {
  const value = String(identifier || '').trim();
  if (value.includes('@')) {
    const { error } = await db.auth.signInWithPassword({ email: value.toLowerCase(), password });
    if (error) throw error;
    return;
  }
  const { data, error } = await db.functions.invoke('connexion-identifiant', { body: { identifier: value, password } });
  if (error) throw error;
  if (!data?.access_token || !data?.refresh_token) throw new Error('identifiants_invalides');
  const { error: sessionError } = await db.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
  if (sessionError) throw sessionError;
}
// Compte créé et confirmé tout de suite par la fonction « inscription » ; repli sur l'inscription classique si elle est indisponible.
async function createAccount(body) {
  const { error } = await db.functions.invoke('inscription', { body });
  if (!error) return true;
  const res = error.context; const st = res?.status;
  if (st === 409) throw new Error('user_already_exists');
  if (st === 422 || st === 400) { const j = await res.json().catch(() => ({})); throw new Error(j.code || 'creation_impossible'); }
  return false;
}
const makeHandle = (name) => {
  const base = String(name).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 22) || 'membre';
  return base + '.' + crypto.randomUUID().replace(/-/g, '').slice(0, 7);
};

export async function signUp({ password, full_name, requested_role = 'student', requested_details = '' }) {
  const requested = ['student', 'teacher', 'parent'].includes(requested_role) ? requested_role : 'student';
  const login_handle = makeHandle(full_name);
  const email = internalEmail(login_handle);
  const done = await createAccount({ email, password, full_name, requested_role: requested });
  if (!done) throw new Error('creation_impossible');
  await signIn(login_handle, password);
  const { data: current } = await db.auth.getUser();
  if (!current?.user?.id) throw new Error('connexion_impossible');
  const { error } = await db.from('profiles').update({
    login_handle,
    requested_details: String(requested_details || '').trim().slice(0, 500)
  }).eq('id', current.user.id);
  if (error) throw error;
  return { loginHandle: login_handle };
}
export async function resendConfirmation(email) {
  const { error } = await db.auth.resend({ type: 'signup', email, options: { emailRedirectTo: origin() } });
  if (error) throw error;
}
export async function sendReset(email) {
  const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: origin() });
  if (error) throw error;
}
export async function setPassword(password) {
  const { error } = await db.auth.updateUser({ password });
  if (error) throw error;
  S.recovery = false;
}
export async function signOut() {
  try { await db.auth.signOut(); } catch { /* déconnexion locale quand même */ }
  await clearLocal();
}
export async function clearLocal() {
  await local.wipeAll();
  S.user = null; S.profile = null; S.members = []; S.current = null; S.isSuper = false; S.mode = null; S.avatar = ''; S.recovery = false;
  local.setOwner(null);
  emit();
}

export async function requestJoin(_schoolId, roleName) {
  if (roleName !== 'student') throw new Error('role_invalide');
  const { error } = await db.from('school_members').insert({ school_id: CONFIG.schoolId, user_id: S.user.id, role: roleName, status: roleName === 'teacher' ? 'pending' : 'active' });
  if (error) throw error;
  await refreshMembers();
}
export async function cancelJoin(memberId) {
  const { error } = await db.from('school_members').delete().eq('id', memberId);
  if (error) throw error;
  await refreshMembers();
}
export const requestSchool = (name, city) => rpc('request_school', { school_name: name, school_city: city });
export const listSchools = () => db.rpc('list_schools').then(({ data, error }) => { if (error) throw error; return (data || []).filter((s) => s.id === CONFIG.schoolId).map((s) => ({ ...s, name: CONFIG.schoolName, city: CONFIG.schoolCity })); });

// ---------- Démarrage ----------
export async function init() {
  db.auth.onAuthStateChange((event, session) => {
    // Pas d'appel Supabase directement ici : on le décale pour éviter un blocage.
    setTimeout(async () => {
      if (event === 'PASSWORD_RECOVERY') S.recovery = true;
      if (event === 'SIGNED_OUT') { if (S.user) await clearLocal(); return; }
      if (session?.user && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'USER_UPDATED')) {
        const first = !S.user || S.user.id !== session.user.id;
        S.user = session.user;
        if (first && S.ready) { await loadContext().catch(() => {}); }
      }
      emit();
    }, 0);
  });
  const { data } = await db.auth.getSession();
  S.user = data.session?.user || null;
  if (S.user) await loadContext().catch((e) => { console.warn('contexte', e); });
  S.ready = true;
  emit();
}
