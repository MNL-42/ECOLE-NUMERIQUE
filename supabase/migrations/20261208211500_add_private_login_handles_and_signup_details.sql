-- Identifiants personnels pour les comptes élève, parent et professeur.
alter table public.profiles add column if not exists login_handle text;
alter table public.profiles add column if not exists requested_details text not null default '';
create unique index if not exists profiles_login_handle_uidx
  on public.profiles (lower(login_handle))
  where login_handle is not null;
