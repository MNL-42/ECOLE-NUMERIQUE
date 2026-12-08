-- Retirer l'accès aux conversations si le lien ou l'autorisation de contact disparaît.
create or replace function app.in_conversation(c uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists (
    select 1 from public.conversations x
    where x.id=c and auth.uid() in (x.member_a,x.member_b)
      and app.is_member(x.school_id)
      and app.can_contact(x.school_id,case when x.member_a=auth.uid() then x.member_b else x.member_a end)
  );
$$;

drop policy if exists conversations_read on public.conversations;
create policy conversations_read on public.conversations
for select to authenticated using (app.in_conversation(id));

create or replace function public.conversation_peers(school uuid)
returns table(conversation_id uuid,user_id uuid,role text,detail text,avatar_path text)
language sql stable security definer set search_path=''
as $$
  select c.id,o.uid,m.role,
    case m.role
      when 'parent' then 'Parent' || coalesce((select ' de ' || string_agg(sp.full_name,', ' order by sp.full_name)
        from public.parent_links l join public.profiles sp on sp.id=l.student_id
        where l.school_id=school and l.parent_id=o.uid and l.status='active'),'')
      when 'student' then 'Élève' || coalesce((select ' · ' || string_agg(cl.name,', ' order by cl.name)
        from public.class_members x join public.classes cl on cl.id=x.class_id
        where x.school_id=school and x.student_id=o.uid),'')
      when 'teacher' then 'Professeur' || coalesce((select ' · ' || string_agg(distinct s.name,', ')
        from public.teacher_assignments t join public.subjects s on s.id=t.subject_id
        where t.school_id=school and t.teacher_id=o.uid),'')
      else 'Administration' end,
    p.avatar_path
  from public.conversations c
  cross join lateral (select case when c.member_a=auth.uid() then c.member_b else c.member_a end as uid) o
  join public.school_members m on m.school_id=c.school_id and m.user_id=o.uid
  join public.profiles p on p.id=o.uid
  where c.school_id=school and app.is_member(school)
    and auth.uid() in (c.member_a,c.member_b)
    and app.can_contact(school,o.uid);
$$;
