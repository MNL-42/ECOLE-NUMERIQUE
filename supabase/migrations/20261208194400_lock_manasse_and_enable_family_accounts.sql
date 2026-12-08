-- École Numérique — verrou administrateur et espaces famille.
-- L'administrateur unique est le compte Manassé déjà existant.
update public.school_admin_bootstrap
set claimed=true,
    claimed_user='38a6d386-7fc2-4fde-94cf-64172ad0d569'::uuid,
    claimed_at=coalesce(claimed_at,now())
where school_id='ed40fde5-b100-4222-a903-c0ae078ceb6c'::uuid;

create or replace function app.guard_single_school_admin()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
  v_school constant uuid := 'ed40fde5-b100-4222-a903-c0ae078ceb6c'::uuid;
  v_admin constant uuid := '38a6d386-7fc2-4fde-94cf-64172ad0d569'::uuid;
begin
  if tg_op='DELETE' then
    if old.school_id=v_school and old.user_id=v_admin then raise exception 'administrateur_unique_protege'; end if;
    return old;
  end if;
  if new.school_id=v_school and new.user_id=v_admin and (new.role<>'school_admin' or new.status<>'active') then
    raise exception 'administrateur_unique_protege';
  end if;
  if new.school_id=v_school and new.role='school_admin' and new.user_id<>v_admin then
    raise exception 'administrateur_unique_deja_reserve';
  end if;
  if tg_op='UPDATE' and old.school_id=v_school and old.user_id=v_admin
     and (new.school_id<>v_school or new.user_id<>v_admin or new.role<>'school_admin' or new.status<>'active') then
    raise exception 'administrateur_unique_protege';
  end if;
  return new;
end
$$;

drop trigger if exists enforce_single_school_admin on public.school_members;
create trigger enforce_single_school_admin before insert or update or delete on public.school_members
for each row execute function app.guard_single_school_admin();

create or replace function app.on_new_user()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
  v_role text;
  v_status text;
  v_school constant uuid := 'ed40fde5-b100-4222-a903-c0ae078ceb6c'::uuid;
  v_admin constant uuid := '38a6d386-7fc2-4fde-94cf-64172ad0d569'::uuid;
begin
  insert into public.profiles(id,full_name)
  values(new.id,left(coalesce(new.raw_user_meta_data->>'full_name',''),80))
  on conflict(id) do nothing;

  if new.id=v_admin then
    v_role:='school_admin';
    v_status:='active';
  else
    v_role:=case when new.raw_user_meta_data->>'requested_role' in ('teacher','parent')
      then new.raw_user_meta_data->>'requested_role' else 'student' end;
    v_status:=case when v_role in ('teacher','parent') then 'pending' else 'active' end;
  end if;

  insert into public.school_members(school_id,user_id,role,status,email)
  values(v_school,new.id,v_role,v_status,lower(new.email))
  on conflict do nothing;
  return new;
end
$$;

create unique index if not exists student_codes_school_student_uidx on public.student_codes(school_id,student_id);
create unique index if not exists student_codes_school_code_uidx on public.student_codes(school_id,code);

create or replace function app.ensure_student_code()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_code text;
begin
  if new.role='student' and new.status='active'
     and not exists(select 1 from public.student_codes where school_id=new.school_id and student_id=new.user_id) then
    loop
      v_code:=upper(substr(encode(extensions.gen_random_bytes(8),'hex'),1,10));
      begin
        insert into public.student_codes(school_id,student_id,code) values(new.school_id,new.user_id,v_code);
        exit;
      exception when unique_violation then null;
      end;
    end loop;
  end if;
  return new;
end
$$;

drop trigger if exists ensure_student_code_on_member on public.school_members;
create trigger ensure_student_code_on_member after insert or update of role,status on public.school_members
for each row execute function app.ensure_student_code();

insert into public.student_codes(school_id,student_id,code)
select m.school_id,m.user_id,upper(substr(encode(extensions.gen_random_bytes(8),'hex'),1,10))
from public.school_members m
where m.school_id='ed40fde5-b100-4222-a903-c0ae078ceb6c'::uuid and m.role='student' and m.status='active'
on conflict(school_id,student_id) do nothing;

create or replace function app.can_contact(s uuid, other uuid)
returns boolean language plpgsql stable security definer set search_path=''
as $$
declare
  mine text := app.role_in(s);
  theirs text;
  sc public.schools%rowtype;
  student uuid;
  parent uuid;
  adult uuid;
begin
  if mine is null or other=auth.uid() then return false; end if;
  select role into theirs from public.school_members
  where school_id=s and user_id=other and status='active';
  if theirs is null then return false; end if;
  select * into sc from public.schools where id=s;

  if mine in ('teacher','school_admin') and theirs in ('teacher','school_admin') then return true; end if;
  if (mine='school_admin' and theirs in ('student','parent'))
     or (theirs='school_admin' and mine in ('student','parent')) then return true; end if;

  if mine='parent' and theirs='student' then return app.is_parent_of(other,s); end if;
  if mine='student' and theirs='parent' then return app.is_parent_of(auth.uid(),s); end if;

  if (mine='student' and theirs='teacher') or (mine='teacher' and theirs='student') then
    if not sc.students_can_message then return false; end if;
    student:=case when mine='student' then auth.uid() else other end;
    adult:=case when mine='teacher' then auth.uid() else other end;
    return exists(select 1 from public.class_members c join public.teacher_assignments t on t.class_id=c.class_id
      where c.school_id=s and c.student_id=student and t.teacher_id=adult);
  end if;

  if (mine='parent' and theirs='teacher') or (mine='teacher' and theirs='parent') then
    if not sc.parents_can_message_teachers then return false; end if;
    adult:=case when mine='teacher' then auth.uid() else other end;
    parent:=case when mine='parent' then auth.uid() else other end;
    return exists(select 1 from public.parent_links l
      join public.class_members c on c.school_id=l.school_id and c.student_id=l.student_id
      join public.teacher_assignments t on t.class_id=c.class_id
      where l.school_id=s and l.parent_id=parent and l.status='active' and t.teacher_id=adult);
  end if;
  return false;
end
$$;

update public.schools set parents_can_message_teachers=true
where id='ed40fde5-b100-4222-a903-c0ae078ceb6c'::uuid;
