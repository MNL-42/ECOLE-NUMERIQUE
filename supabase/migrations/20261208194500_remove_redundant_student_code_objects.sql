-- Le trigger app.after_member() génère déjà le code élève à partir du défaut de la colonne code.
-- Supprimer le mécanisme redondant et conserver la clé primaire existante.
drop trigger if exists ensure_student_code_on_member on public.school_members;
drop function if exists app.ensure_student_code();
drop index if exists public.student_codes_school_student_uidx;
