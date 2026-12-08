# École Numérique — Institut de la Gombe 2

Portail scolaire installable (PWA) dédié à l’Institut de la Gombe 2, Kinshasa, RDC.

Application : https://mnl-42.github.io/ECOLE-NUMERIQUE/

Ce portail utilise le projet Supabase **ecole-intelligente** déjà actif. Il réutilise les comptes, profils, rôles, classes, cours, leçons, ressources, annonces, devoirs, quiz, résultats, messages, SOS, notifications, absences et emplois du temps existants. Il ne crée pas une deuxième base.

Les ajouts sont :
- `school_roster` : registre administratif d’élèves sans compte Auth obligatoire.
- `roster_attendance` : appel quotidien, présent/absent/en retard et export CSV.
- `radio_episodes` : Radio d’Ombosco, émissions audio, vidéo et articles.
- Bucket Storage `radio-ombosco` : médias de la radio, dépôt réservé au personnel autorisé.

Le SQL est conservé dans `supabase/schema.sql` et a déjà été exécuté sur la base connectée. Ne pas rejouer les anciennes migrations sur cette base initialisée.

GitHub Pages : Settings → Pages → Deploy from a branch → main → /(root).
La clé de `config.js` est une clé publique publishable. Ne jamais placer une clé secrète ou service_role dans le navigateur. Les permissions réelles sont appliquées par RLS.
