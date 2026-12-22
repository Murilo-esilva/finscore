-- FinScore / Supabase
-- Atualiza create_account para persistir include_in_cash, include_in_net_worth e color
-- ja na criacao, removendo as assinaturas legadas (7 params de 0001 e 5 params de 0003).

drop function if exists public.create_account(
  text, public.account_type, bigint, date, boolean, boolean, text
);

drop function if exists public.create_account(
  text, public.account_type, bigint, date, boolean
);

create function public.create_account(
  p_name text,
  p_type public.account_type,
  p_opening_cents bigint default 0,
  p_opening_on date default current_date,
  p_include_in_cash boolean default true,
  p_include_in_net_worth boolean default true,
  p_color text default null
)
returns public.accounts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_account public.accounts;
  v_direction public.entry_direction;
  v_opening_cents bigint := coalesce(p_opening_cents, 0);
  v_opening_on date := coalesce(p_opening_on, current_date);
  v_include_in_cash boolean := coalesce(p_include_in_cash, true);
  v_include_in_net_worth boolean := coalesce(p_include_in_net_worth, true);
  v_color text := nullif(trim(p_color), '');
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  if nullif(trim(p_name), '') is null then
    raise exception 'account_name_required';
  end if;

  if p_type is null then
    raise exception 'account_type_required';
  end if;

  if p_type = 'credit_card'::public.account_type then
    v_include_in_cash := false;
  end if;

  if exists (
    select 1
      from public.accounts a
     where a.user_id = v_user_id
       and a.status = 'active'::public.account_status
       and lower(trim(a.name)) = lower(trim(p_name))
  ) then
    raise exception 'account_name_already_exists';
  end if;

  insert into public.accounts (
    user_id,
    name,
    type,
    status,
    opening_balance_on,
    include_in_cash,
    include_in_net_worth,
    color,
    opening_balance_cents
  )
  values (
    v_user_id,
    trim(p_name),
    p_type,
    'active'::public.account_status,
    v_opening_on,
    v_include_in_cash,
    v_include_in_net_worth,
    v_color,
    v_opening_cents
  )
  returning * into v_account;

  if v_opening_cents <> 0 then
    v_direction := case
      when v_opening_cents > 0 then 'credit'::public.entry_direction
      else 'debit'::public.entry_direction
    end;

    insert into public.transactions (
      user_id,
      account_id,
      kind,
      direction,
      amount_cents,
      occurred_on,
      budget_on,
      description,
      metadata
    )
    values (
      v_user_id,
      v_account.id,
      'opening_balance'::public.transaction_kind,
      v_direction,
      abs(v_opening_cents),
      v_opening_on,
      null,
      'Saldo inicial',
      jsonb_build_object('source', 'create_account')
    );
  end if;

  return v_account;
end;
$$;

revoke all on function public.create_account(
  text, public.account_type, bigint, date, boolean, boolean, text
) from public;

grant execute on function public.create_account(
  text, public.account_type, bigint, date, boolean, boolean, text
) to authenticated;

notify pgrst, 'reload schema';
