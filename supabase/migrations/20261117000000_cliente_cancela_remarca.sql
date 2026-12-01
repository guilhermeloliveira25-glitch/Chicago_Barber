-- =====================================================================
-- Chicago Barber: o cliente cancela ou remarca o PRÓPRIO agendamento
--
-- Regras (todas validadas aqui no banco, então não dá para burlar pelo site):
--   * só o dono do agendamento mexe nele, e só se estiver "confirmed"
--   * só até 2 horas antes do horário (mude v_min_hours nas duas funções
--     e SITE.minNoticeHours em lib/site.ts se quiser outro prazo)
--   * remarcar mantém serviços e duração, e usa a mesma checagem de
--     conflito/expediente/domingo do agendamento (com a trava por data)
--
-- Rodar no Supabase: SQL Editor > New query > colar tudo > Run.
-- Pré-requisito: migração 20261115000000 (create_appointment / get_busy_slots).
-- É seguro rodar mais de uma vez.
-- =====================================================================

-- 1) get_busy_slots agora aceita "ignorar este agendamento" (para a remarcação
--    não tratar o horário atual do próprio cliente como ocupado).
--    O site atual continua chamando só com a data, e isso segue funcionando.
drop function if exists public.get_busy_slots(date);

create or replace function public.get_busy_slots(
  p_date    date,
  p_exclude uuid default null
)
returns table (starts_at text, ends_at text)
language sql
stable
security definer
set search_path = public
as $$
  select to_char(a.start_time, 'HH24:MI'),
         to_char(a.end_time,   'HH24:MI')
  from public.appointments a
  where a.date = p_date
    and a.status <> 'cancelled'
    and (p_exclude is null or a.id <> p_exclude)
  order by a.start_time;
$$;

revoke all on function public.get_busy_slots(date, uuid) from public, anon;
grant execute on function public.get_busy_slots(date, uuid) to authenticated;

-- 2) Cliente cancela o próprio agendamento
create or replace function public.cancel_my_appointment(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid       uuid := auth.uid();
  v_now       timestamp := (now() at time zone 'America/Sao_Paulo');
  v_min_hours constant integer := 2;
  v_row       public.appointments;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select a.* into v_row
  from public.appointments a
  where a.id = p_id
    and a.user_id = v_uid
  for update;

  if not found then
    raise exception 'not_found';
  end if;

  if v_row.status <> 'confirmed' then
    raise exception 'not_active';
  end if;

  if (v_row.date + v_row.start_time) < v_now + make_interval(hours => v_min_hours) then
    raise exception 'too_late';
  end if;

  update public.appointments
     set status = 'cancelled'
   where id = v_row.id;
end;
$$;

revoke all on function public.cancel_my_appointment(uuid) from public, anon;
grant execute on function public.cancel_my_appointment(uuid) to authenticated;

-- 3) Cliente remarca o próprio agendamento
create or replace function public.reschedule_my_appointment(
  p_id    uuid,
  p_date  date,
  p_start time
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid       uuid := auth.uid();
  v_now       timestamp := (now() at time zone 'America/Sao_Paulo');
  v_min_hours constant integer := 2;
  v_row       public.appointments;
  v_duration  integer;
  v_start_min integer;
  v_end       time;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  if p_date is null or p_start is null then
    raise exception 'invalid_request';
  end if;

  select a.* into v_row
  from public.appointments a
  where a.id = p_id
    and a.user_id = v_uid
  for update;

  if not found then
    raise exception 'not_found';
  end if;

  if v_row.status <> 'confirmed' then
    raise exception 'not_active';
  end if;

  if (v_row.date + v_row.start_time) < v_now + make_interval(hours => v_min_hours) then
    raise exception 'too_late';
  end if;

  v_duration := v_row.total_duration::integer;

  if p_date < v_now::date or p_date > (v_now::date + interval '1 month')::date then
    raise exception 'invalid_date';
  end if;

  if extract(dow from p_date) = 0 then
    raise exception 'closed_day';
  end if;

  v_start_min := extract(hour from p_start)::integer * 60 + extract(minute from p_start)::integer;

  if v_start_min < 9 * 60 or v_start_min + v_duration > 19 * 60 then
    raise exception 'invalid_time';
  end if;

  if (p_date + p_start) <= v_now then
    raise exception 'past';
  end if;

  perform pg_advisory_xact_lock(hashtext('agenda:' || p_date::text));

  v_end := p_start + make_interval(mins => v_duration);

  if exists (
    select 1
    from public.appointments other
    where other.id <> v_row.id
      and other.date = p_date
      and other.status <> 'cancelled'
      and p_start < other.end_time
      and v_end   > other.start_time
  ) then
    raise exception 'slot_taken';
  end if;

  update public.appointments
     set date       = p_date,
         start_time = p_start,
         end_time   = v_end
   where id = v_row.id;

  return jsonb_build_object(
    'appointmentId', v_row.id::text,
    'date',          p_date,
    'startTime',     to_char(p_start, 'HH24:MI'),
    'endTime',       to_char(v_end,   'HH24:MI')
  );
end;
$$;

revoke all on function public.reschedule_my_appointment(uuid, date, time) from public, anon;
grant execute on function public.reschedule_my_appointment(uuid, date, time) to authenticated;
