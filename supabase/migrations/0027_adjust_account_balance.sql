-- FinScore / Supabase
-- Permite ajustar manualmente o saldo atual de uma conta ativa
-- registrando uma transação de ajuste (`kind = 'adjustment'`) com a diferença exata.

drop function if exists public.adjust_account_balance(uuid, bigint, text);

create function public.adjust_account_balance(
  p_account_id uuid,
  p_target_balance_cents bigint,
  p_reason text default 'Ajuste manual de saldo'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_account public.accounts;
  v_opening_tx bigint := 0;
  v_delta bigint := 0;
  v_current_balance bigint := 0;
  v_diff bigint := 0;
  v_direction public.entry_direction;
  v_tx public.transactions;
  v_desc text;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  if p_account_id is null then
    raise exception 'account_required';
  end if;

  if p_target_balance_cents is null then
    raise exception 'amount_required';
  end if;

  select *
    into v_account
    from public.accounts a
   where a.id = p_account_id
     and a.user_id = v_user_id
     and a.status = 'active'::public.account_status
   for update;

  if not found then
    raise exception 'account_not_found';
  end if;

  select
    coalesce(sum(
      case when t.kind = 'opening_balance'::public.transaction_kind then
        case when t.direction = 'credit'::public.entry_direction
          then t.amount_cents else -t.amount_cents end
      else 0 end
    ), 0),
    coalesce(sum(
      case when t.kind <> 'opening_balance'::public.transaction_kind
                and t.occurred_on <= current_date then
        case when t.direction = 'credit'::public.entry_direction
          then t.amount_cents else -t.amount_cents end
      else 0 end
    ), 0)
    into v_opening_tx, v_delta
    from public.transactions t
   where t.account_id = p_account_id;

  v_current_balance := (
    case
      when v_account.opening_balance_cents <> 0 then v_account.opening_balance_cents
      else v_opening_tx
    end
    + v_delta
  )::bigint;

  v_diff := p_target_balance_cents - v_current_balance;

  if v_diff = 0 then
    return jsonb_build_object(
      'adjusted', false,
      'account_id', p_account_id,
      'previous_balance_cents', v_current_balance,
      'new_balance_cents', v_current_balance,
      'diff_cents', 0
    );
  end if;

  v_direction := case
    when v_diff > 0 then 'credit'::public.entry_direction
    else 'debit'::public.entry_direction
  end;

  v_desc := coalesce(nullif(trim(p_reason), ''), 'Ajuste manual de saldo');

  insert into public.transactions (
    user_id,
    account_id,
    category_id,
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
    p_account_id,
    null,
    'adjustment'::public.transaction_kind,
    v_direction,
    abs(v_diff),
    current_date,
    null,
    v_desc,
    jsonb_build_object(
      'source', 'adjust_account_balance',
      'previous_balance_cents', v_current_balance,
      'target_balance_cents', p_target_balance_cents
    )
  )
  returning * into v_tx;

  return jsonb_build_object(
    'adjusted', true,
    'account_id', p_account_id,
    'transaction_id', v_tx.id,
    'previous_balance_cents', v_current_balance,
    'new_balance_cents', p_target_balance_cents,
    'diff_cents', v_diff
  );
end;
$$;

revoke all on function public.adjust_account_balance(uuid, bigint, text) from public;
grant execute on function public.adjust_account_balance(uuid, bigint, text) to authenticated;

notify pgrst, 'reload schema';
