-- FinScore / Supabase
-- Persistencia de perfil (public.profiles) e preferencias do usuario (public.user_preferences)
-- com RLS e RPCs SECURITY DEFINER.

-- 1. Tabela public.profiles
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  monthly_income_cents bigint not null default 0,
  monthly_budget_cents bigint not null default 0,
  savings_goal_cents bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_monthly_income_non_negative check (monthly_income_cents >= 0),
  constraint profiles_monthly_budget_non_negative check (monthly_budget_cents >= 0),
  constraint profiles_savings_goal_non_negative check (savings_goal_cents >= 0)
);

alter table public.profiles
  add column if not exists display_name text,
  add column if not exists monthly_income_cents bigint not null default 0,
  add column if not exists monthly_budget_cents bigint not null default 0,
  add column if not exists savings_goal_cents bigint not null default 0,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.profiles enable row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own
  on public.profiles
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own
  on public.profiles
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update on public.profiles to authenticated;


-- 2. Tabela public.user_preferences (garantia defensiva sobre o schema base existente)
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  timezone text not null default 'America/Sao_Paulo',
  projection_horizon_months integer not null default 12,
  currency text not null default 'BRL',
  theme text not null default 'system',
  updated_at timestamptz not null default now()
);

alter table public.user_preferences
  add column if not exists timezone text not null default 'America/Sao_Paulo',
  add column if not exists projection_horizon_months integer not null default 12,
  add column if not exists currency text not null default 'BRL',
  add column if not exists theme text not null default 'system',
  add column if not exists updated_at timestamptz not null default now();

-- Normaliza eventuais linhas legadas antes de deduplicar e aplicar constraints/indices.
update public.user_preferences
   set projection_horizon_months = greatest(1, least(coalesce(projection_horizon_months, 12), 120))
 where projection_horizon_months is null
    or projection_horizon_months < 1
    or projection_horizon_months > 120;

update public.user_preferences
   set theme = 'system'
 where theme is null
    or theme not in ('light', 'dark', 'system');

update public.user_preferences up
   set timezone = case
         when nullif(trim(up.timezone), '') is not null
          and exists (
            select 1
              from pg_catalog.pg_timezone_names tz
             where tz.name = trim(up.timezone)
          )
         then trim(up.timezone)
         else 'America/Sao_Paulo'
       end
 where up.timezone is null
    or trim(up.timezone) = ''
    or up.timezone <> trim(up.timezone)
    or not exists (
      select 1
        from pg_catalog.pg_timezone_names tz
       where tz.name = up.timezone
    );

update public.user_preferences
   set currency = case
         when upper(trim(coalesce(currency, ''))) ~ '^[A-Z]{3}$'
         then upper(trim(currency))
         else 'BRL'
       end
 where currency is null
    or currency !~ '^[A-Z]{3}$';

-- Remove duplicatas legadas por user_id mantendo o registro mais recente.
delete from public.user_preferences a
 using (
   select ctid
     from (
       select ctid,
              row_number() over (
                partition by user_id
                order by updated_at desc nulls last, ctid desc
              ) as rn
         from public.user_preferences
        where user_id is not null
     ) ranked
    where ranked.rn > 1
 ) dup
where a.ctid = dup.ctid;

do $$
begin
  if not exists (
    select 1
      from pg_catalog.pg_constraint
     where conname = 'user_preferences_theme_check'
       and conrelid = 'public.user_preferences'::regclass
  ) then
    alter table public.user_preferences
      add constraint user_preferences_theme_check
      check (theme in ('light', 'dark', 'system'));
  end if;

  if not exists (
    select 1
      from pg_catalog.pg_constraint
     where conname = 'user_preferences_horizon_check'
       and conrelid = 'public.user_preferences'::regclass
  ) then
    alter table public.user_preferences
      add constraint user_preferences_horizon_check
      check (projection_horizon_months between 1 and 120);
  end if;

  if not exists (
    select 1
      from pg_catalog.pg_constraint
     where conname = 'user_preferences_currency_check'
       and conrelid = 'public.user_preferences'::regclass
  ) then
    alter table public.user_preferences
      add constraint user_preferences_currency_check
      check (currency ~ '^[A-Z]{3}$');
  end if;

  if not exists (
    select 1
      from pg_catalog.pg_index i
      join pg_catalog.pg_attribute a
        on a.attrelid = i.indrelid
       and a.attname = 'user_id'
       and not a.attisdropped
     where i.indrelid = 'public.user_preferences'::regclass
       and i.indisunique
       and i.indisvalid
       and i.indpred is null
       and i.indexprs is null
       and i.indnkeyatts = 1
       and i.indkey[0] = a.attnum
  ) then
    create unique index user_preferences_user_id_uq
      on public.user_preferences (user_id);
  end if;
end;
$$;

alter table public.user_preferences enable row level security;

drop policy if exists user_preferences_select_own on public.user_preferences;
create policy user_preferences_select_own
  on public.user_preferences
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists user_preferences_insert_own on public.user_preferences;
create policy user_preferences_insert_own
  on public.user_preferences
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists user_preferences_update_own on public.user_preferences;
create policy user_preferences_update_own
  on public.user_preferences
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update on public.user_preferences to authenticated;


-- 3. RPCs de Perfil
drop function if exists public.get_my_profile();

create function public.get_my_profile()
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select *
    into v_profile
    from public.profiles p
   where p.user_id = v_user_id;

  if found then
    return v_profile;
  end if;

  insert into public.profiles (user_id)
  values (v_user_id)
  on conflict (user_id) do nothing;

  select *
    into v_profile
    from public.profiles p
   where p.user_id = v_user_id;

  return v_profile;
end;
$$;

revoke all on function public.get_my_profile() from public;
grant execute on function public.get_my_profile() to authenticated;


drop function if exists public.upsert_my_profile(text, bigint, bigint, bigint);

create function public.upsert_my_profile(
  p_display_name text default null,
  p_monthly_income_cents bigint default 0,
  p_monthly_budget_cents bigint default 0,
  p_savings_goal_cents bigint default 0
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles;
  v_name text;
  v_income bigint;
  v_budget bigint;
  v_savings bigint;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  v_name := nullif(trim(coalesce(p_display_name, '')), '');
  if v_name is not null and char_length(v_name) > 120 then
    raise exception 'display_name_too_long';
  end if;

  v_income := coalesce(p_monthly_income_cents, 0);
  v_budget := coalesce(p_monthly_budget_cents, 0);
  v_savings := coalesce(p_savings_goal_cents, 0);

  if v_income < 0 or v_budget < 0 or v_savings < 0 then
    raise exception 'profile_amounts_must_be_non_negative';
  end if;

  insert into public.profiles (
    user_id,
    display_name,
    monthly_income_cents,
    monthly_budget_cents,
    savings_goal_cents,
    created_at,
    updated_at
  )
  values (
    v_user_id,
    v_name,
    v_income,
    v_budget,
    v_savings,
    now(),
    now()
  )
  on conflict (user_id) do update
     set display_name = excluded.display_name,
         monthly_income_cents = excluded.monthly_income_cents,
         monthly_budget_cents = excluded.monthly_budget_cents,
         savings_goal_cents = excluded.savings_goal_cents,
         updated_at = now()
  returning * into v_profile;

  return v_profile;
end;
$$;

revoke all on function public.upsert_my_profile(text, bigint, bigint, bigint) from public;
grant execute on function public.upsert_my_profile(text, bigint, bigint, bigint) to authenticated;


-- 4. RPCs de Preferencias
drop function if exists public.get_my_preferences();

create function public.get_my_preferences()
returns public.user_preferences
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_prefs public.user_preferences;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select *
    into v_prefs
    from public.user_preferences up
   where up.user_id = v_user_id
   limit 1;

  if not found then
    begin
      insert into public.user_preferences (
        user_id,
        timezone,
        projection_horizon_months,
        currency,
        theme,
        updated_at
      )
      values (
        v_user_id,
        'America/Sao_Paulo',
        12,
        'BRL',
        'system',
        now()
      )
      returning * into v_prefs;
    exception
      when unique_violation then
        select *
          into v_prefs
          from public.user_preferences up
         where up.user_id = v_user_id
         limit 1;
    end;
  end if;

  v_prefs.timezone := coalesce(nullif(trim(v_prefs.timezone), ''), 'America/Sao_Paulo');
  v_prefs.projection_horizon_months := greatest(1, least(coalesce(v_prefs.projection_horizon_months, 12), 120));
  v_prefs.currency := case
    when upper(trim(coalesce(v_prefs.currency, ''))) ~ '^[A-Z]{3}$' then upper(trim(v_prefs.currency))
    else 'BRL'
  end;
  v_prefs.theme := case
    when v_prefs.theme in ('light', 'dark', 'system') then v_prefs.theme
    else 'system'
  end;

  return v_prefs;
end;
$$;

revoke all on function public.get_my_preferences() from public;
grant execute on function public.get_my_preferences() to authenticated;


drop function if exists public.upsert_my_preferences(integer, text, text, text);

create function public.upsert_my_preferences(
  p_projection_horizon_months integer default null,
  p_timezone text default null,
  p_currency text default null,
  p_theme text default null
)
returns public.user_preferences
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_current public.user_preferences;
  v_prefs public.user_preferences;
  v_prev_horizon integer;
  v_prev_timezone text;
  v_horizon integer;
  v_timezone text;
  v_currency text;
  v_theme text;
  v_should_materialize boolean;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select *
    into v_current
    from public.user_preferences up
   where up.user_id = v_user_id
   limit 1;

  v_prev_horizon := greatest(1, least(coalesce(v_current.projection_horizon_months, 12), 120));
  v_prev_timezone := coalesce(nullif(trim(v_current.timezone), ''), 'America/Sao_Paulo');

  -- Clamp projection_horizon_months to 1..120.
  if p_projection_horizon_months is not null then
    v_horizon := greatest(1, least(p_projection_horizon_months, 120));
  else
    v_horizon := v_prev_horizon;
  end if;

  -- Validate timezone against pg_catalog.pg_timezone_names so AT TIME ZONE never fails.
  if nullif(trim(p_timezone), '') is not null then
    v_timezone := trim(p_timezone);
    if not exists (
      select 1
        from pg_catalog.pg_timezone_names
       where name = v_timezone
    ) then
      raise exception 'invalid_timezone';
    end if;
  else
    v_timezone := v_prev_timezone;
  end if;

  -- Validate ISO-4217-style 3-letter currency code.
  if nullif(trim(p_currency), '') is not null then
    v_currency := upper(trim(p_currency));
    if v_currency !~ '^[A-Z]{3}$' then
      raise exception 'invalid_currency';
    end if;
  else
    v_currency := case
      when upper(trim(coalesce(v_current.currency, ''))) ~ '^[A-Z]{3}$' then upper(trim(v_current.currency))
      else 'BRL'
    end;
  end if;

  -- Validate theme.
  if nullif(trim(p_theme), '') is not null then
    v_theme := lower(trim(p_theme));
    if v_theme not in ('light', 'dark', 'system') then
      raise exception 'invalid_theme';
    end if;
  else
    v_theme := case
      when v_current.theme in ('light', 'dark', 'system') then v_current.theme
      else 'system'
    end;
  end if;

  v_should_materialize := (
    v_horizon is distinct from v_prev_horizon
    or v_timezone is distinct from v_prev_timezone
  );

  -- Safe UPDATE + IF NOT FOUND THEN INSERT (protected by PK or user_preferences_user_id_uq).
  update public.user_preferences
     set timezone = v_timezone,
         projection_horizon_months = v_horizon,
         currency = v_currency,
         theme = v_theme,
         updated_at = now()
   where user_id = v_user_id
  returning * into v_prefs;

  if not found then
    begin
      insert into public.user_preferences (
        user_id,
        timezone,
        projection_horizon_months,
        currency,
        theme,
        updated_at
      )
      values (
        v_user_id,
        v_timezone,
        v_horizon,
        v_currency,
        v_theme,
        now()
      )
      returning * into v_prefs;
    exception
      when unique_violation then
        update public.user_preferences
           set timezone = v_timezone,
               projection_horizon_months = v_horizon,
               currency = v_currency,
               theme = v_theme,
               updated_at = now()
         where user_id = v_user_id
        returning * into v_prefs;
    end;
  end if;

  if v_should_materialize then
    perform public.materialize_my_recurrences();
  end if;

  return v_prefs;
end;
$$;

revoke all on function public.upsert_my_preferences(integer, text, text, text) from public;
grant execute on function public.upsert_my_preferences(integer, text, text, text) to authenticated;

notify pgrst, 'reload schema';
