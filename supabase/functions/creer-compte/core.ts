// Logique pure de la création de compte (testable sans serveur) : noms, mot de passe, identifiant.
export const DOMAINE = 'accounts.ecole-numerique.invalid';
export const ROLES = ['student', 'teacher', 'parent'] as const;

export type Demande = {
  nom: string; postnom: string; prenom: string; password: string;
  role: (typeof ROLES)[number]; details: string; nomComplet: string;
};

const NOM_OK = /^[\p{L}][\p{L}\p{M}' .-]{1,39}$/u;

export const nettoyer = (v: unknown): string => String(v ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

export function slug(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}
const premierMot = (s: string) => s.split(/[\s.-]+/).filter(Boolean)[0] ?? '';

export function lireDemande(b: Record<string, unknown>): { ok: true; v: Demande } | { ok: false; code: string } {
  const nom = nettoyer(b.nom), postnom = nettoyer(b.postnom), prenom = nettoyer(b.prenom);
  if (!NOM_OK.test(nom)) return { ok: false, code: 'nom_invalide' };
  if (!NOM_OK.test(postnom)) return { ok: false, code: 'postnom_invalide' };
  if (!NOM_OK.test(prenom)) return { ok: false, code: 'prenom_invalide' };
  const password = String(b.password ?? '');
  const octets = new TextEncoder().encode(password).length;
  if (password.length < 8 || octets > 72) return { ok: false, code: 'mot_de_passe_invalide' };
  const demande = String(b.requested_role ?? '');
  const role = (ROLES as readonly string[]).includes(demande) ? (demande as Demande['role']) : 'student';
  const details = String(b.details ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500);
  return { ok: true, v: { nom, postnom, prenom, password, role, details, nomComplet: `${nom} ${postnom} ${prenom}` } };
}

// Identifiant lisible : prenom.nom, puis avec quelques chiffres si déjà pris. 4 à 40 caractères [a-z0-9.].
export function baseIdentifiant(prenom: string, nom: string): string {
  const parts = [slug(premierMot(prenom)).slice(0, 14), slug(premierMot(nom)).slice(0, 14)].filter(Boolean);
  return parts.join('.') || 'membre';
}
export function candidat(base: string, essai: number, hasard: () => number = Math.random): string {
  const chiffres = (n: number) => Array.from({ length: n }, () => Math.floor(hasard() * 10)).join('');
  if (essai === 0 && base.length >= 4) return base;
  return base + chiffres(essai < 4 ? 2 : 3);
}
export const identifiantValide = (h: string) => /^[a-z0-9.]{4,40}$/.test(h);
