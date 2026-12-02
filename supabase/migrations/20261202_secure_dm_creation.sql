-- Nexora migration: secure DM conversation creation through a checked RPC.
drop policy if exists "Users can create DM conversations" on public.dm_conversations;
drop policy if exists "Users can add themselves to DM conversations" on public.dm_participants;

create or replace function public.create_dm_conversation(p_friend_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_conversation_id uuid;
begin
  if v_user_id is null then raise exception 'You must be signed in'; end if;
  if p_friend_id is null or p_friend_id = v_user_id then raise exception 'Choose another user'; end if;
  if not exists (
    select 1 from public.friendships f
    where (f.user_id = v_user_id and f.friend_id = p_friend_id)
       or (f.user_id = p_friend_id and f.friend_id = v_user_id)
  ) then raise exception 'You can only message a friend'; end if;

  select c.id into v_conversation_id
  from public.dm_conversations c
  join public.dm_participants me on me.conversation_id = c.id and me.user_id = v_user_id
  join public.dm_participants them on them.conversation_id = c.id and them.user_id = p_friend_id
  where (select count(*) from public.dm_participants p where p.conversation_id = c.id) = 2
  order by c.created_at desc limit 1;

  if v_conversation_id is null then
    insert into public.dm_conversations default values returning id into v_conversation_id;
    insert into public.dm_participants (conversation_id, user_id)
    values (v_conversation_id, v_user_id), (v_conversation_id, p_friend_id);
  end if;
  return v_conversation_id;
end;
$$;

revoke all on function public.create_dm_conversation(uuid) from public;
revoke all on function public.create_dm_conversation(uuid) from anon;
grant execute on function public.create_dm_conversation(uuid) to authenticated;
