// Création d'un compte sans adresse e-mail : nom, post-nom, prénom, mot de passe.
// Le serveur génère l'identifiant, crée le compte déjà confirmé et enregistre le profil AVANT de répondre.
// Professeurs et parents restent « en attente » jusqu'à validation par l'administrateur (déclencheur app.on_new_user).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { DOMAINE, baseIdentifiant, candidat, lireDemande } from './core.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const dejaPris = (e: { code?: string; message?: string }) =>
  e.code === 'email_exists' || /already|registered|exists/i.test(e.message ?? '');

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ code: 'methode' }, 405);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return reply({ code: 'requete_invalide' }, 400); }

  const lu = lireDemande(b);
  if (!lu.ok) return reply({ code: lu.code }, 422);
  const d = lu.v;

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const base = baseIdentifiant(d.prenom, d.nom);

  for (let essai = 0; essai < 8; essai++) {
    const identifiant = candidat(base, essai);
    const { data, error } = await admin.auth.admin.createUser({
      email: `${identifiant}@${DOMAINE}`,
      password: d.password,
      email_confirm: true,
      user_metadata: { full_name: d.nomComplet, requested_role: d.role },
    });
    if (error) {
      if (dejaPris(error)) continue; // identifiant déjà utilisé : on essaie le suivant
      if (error.code === 'weak_password') return reply({ code: 'mot_de_passe_faible' }, 422);
      console.error('creation', error.code, error.status, error.message);
      return reply({ code: 'creation_impossible', raison: error.code ?? String(error.status ?? '') }, 400);
    }
    const id = data.user.id;
    const { error: e2 } = await admin.from('profiles').update({ login_handle: identifiant, requested_details: d.details }).eq('id', id);
    if (e2) {
      console.error('profil', e2.message);
      await admin.auth.admin.deleteUser(id); // on ne laisse jamais un compte sans identifiant enregistré
      return reply({ code: 'creation_impossible', raison: 'profil' }, 500);
    }
    const { data: m } = await admin.from('school_members').select('role, status').eq('user_id', id).maybeSingle();
    return reply({ ok: true, identifiant, role: m?.role ?? d.role, statut: m?.status ?? 'pending' });
  }
  return reply({ code: 'creation_impossible', raison: 'identifiants_epuises' }, 409);
});
