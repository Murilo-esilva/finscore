-- FinScore / Supabase
-- 1) Edicao direta de lancamentos realizados (expense/income nao estornados).
-- 2) Transferencias entre contas com par debito/credito vinculado por transfer_id.
-- 3) Reversao atomica do par de transferencia (com lock deterministico anti-deadlock)
--    e registro de reversed_kind em metadata.

drop function if exists public.update_transaction(
  uuid, uuid, uuid, bigint, date, text, date
);

create function public.update_transaction(
  p_id uuid,
  p_account_id uuid,
  p_category_id uuid,
  p_amount_cents bigint,
  p_occurred_on date,
  p_description text,
  p_budget_on date default null
)
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_existing public.transactions;
  v_updated public.transactions;
  v_budget_on date;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  if p_id is null then
    raise exception 'transaction_not_found';
  end if;

  if p_account_id is null then
    raise exception 'account_required';
  end if;

  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'amount_must_be_positive';
  end if;

  if p_occurred_on is null then
    raise exception 'transaction_date_required';
  end if;

  if nullif(trim(p_description), '') is null then
    raise exception 'description_required';
  end if;

  select *
    into v_existing
    from public.transactions t
   where t.id = p_id
     and t.user_id = v_user_id
     for update;

  if not found then
    raise exception 'transaction_not_found';
  end if;

  if v_existing.kind in (
    'opening_balance'::public.transaction_kind,
    'reversal'::public.transaction_kind,
    'transfer'::public.transaction_kind
  ) or v_existing.transfer_id is not null then
    raise exception 'transaction_not_editable';
  end if;

  if exists (
    select 1
      from public.transactions r
     where r.user_id = v_user_id
       and r.original_transaction_id = v_existing.id
       and r.kind = 'reversal'::public.transaction_kind
  ) then
    raise exception 'transaction_already_reversed';
  end if;

  if not exists (
    select 1
      from public.accounts a
     where a.id = p_account_id
       and a.user_id = v_user_id
       and a.status = 'active'::public.account_status
  ) then
    raise exception 'account_not_found';
  end if;

  if v_existing.kind = 'expense'::public.transaction_kind and p_category_id is null then
    raise exception 'category_required_for_expense';
  end if;

  if p_category_id is not null and not exists (
    select 1
      from public.categories c
     where c.id = p_category_id
       and (c.archived_at is null or c.id = v_existing.category_id)
       and (c.user_id is null or c.user_id = v_user_id)
       and c.nature = case
         when v_existing.kind = 'expense'::public.transaction_kind then 'expense'::public.category_nature
         when v_existing.kind = 'income'::public.transaction_kind then 'income'::public.category_nature
         else c.nature
       end
  ) then
    raise exception 'category_nature_mismatch';
  end if;

  if p_budget_on is not null and p_budget_on < p_occurred_on then
    raise exception 'budget_date_before_occurrence';
  end if;

  v_budget_on := case
    when v_existing.kind = 'expense'::public.transaction_kind
      then coalesce(p_budget_on, p_occurred_on)
    else p_budget_on
  end;

  update public.transactions
     set account_id = p_account_id,
         category_id = p_category_id,
         amount_cents = p_amount_cents,
         occurred_on = p_occurred_on,
         budget_on = v_budget_on,
         description = trim(p_description),
         updated_at = now()
   where id = v_existing.id
     and user_id = v_user_id
  returning * into v_updated;

  return v_updated;
end;
$$;

revoke all on function public.update_transaction(
  uuid, uuid, uuid, bigint, date, text, date
) from public;

grant execute on function public.update_transaction(
  uuid, uuid, uuid, bigint, date, text, date
) to authenticated;


drop function if exists public.create_transfer(
  uuid, uuid, bigint, date, text
);

create function public.create_transfer(
  p_from_account_id uuid,
  p_to_account_id uuid,
  p_amount_cents bigint,
  p_occurred_on date default current_date,
  p_description text default 'Transferência entre contas'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_from_account public.accounts;
  v_to_account public.accounts;
  v_occurred_on date := coalesce(p_occurred_on, current_date);
  v_description text := coalesce(nullif(trim(p_description), ''), 'Transferência entre contas');
  v_transfer_id uuid := gen_random_uuid();
  v_debit_tx public.transactions;
  v_credit_tx public.transactions;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  if p_from_account_id is null or p_to_account_id is null then
    raise exception 'account_required';
  end if;

  if p_from_account_id = p_to_account_id then
    raise exception 'transfer_same_account';
  end if;

  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'amount_must_be_positive';
  end if;

  select *
    into v_from_account
    from public.accounts a
   where a.id = p_from_account_id
     and a.user_id = v_user_id
     and a.status = 'active'::public.account_status;

  if not found then
    raise exception 'account_not_found';
  end if;

  select *
    into v_to_account
    from public.accounts a
   where a.id = p_to_account_id
     and a.user_id = v_user_id
     and a.status = 'active'::public.account_status;

  if not found then
    raise exception 'account_not_found';
  end if;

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
    transfer_id,
    metadata
  )
  values (
    v_user_id,
    p_from_account_id,
    null,
    'transfer'::public.transaction_kind,
    'debit'::public.entry_direction,
    p_amount_cents,
    v_occurred_on,
    null,
    v_description,
    v_transfer_id,
    jsonb_build_object(
      'source', 'create_transfer',
      'leg', 'debit',
      'counterpart_account_id', p_to_account_id,
      'counterpart_account_name', v_to_account.name
    )
  )
  returning * into v_debit_tx;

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
    transfer_id,
    metadata
  )
  values (
    v_user_id,
    p_to_account_id,
    null,
    'transfer'::public.transaction_kind,
    'credit'::public.entry_direction,
    p_amount_cents,
    v_occurred_on,
    null,
    v_description,
    v_transfer_id,
    jsonb_build_object(
      'source', 'create_transfer',
      'leg', 'credit',
      'counterpart_account_id', p_from_account_id,
      'counterpart_account_name', v_from_account.name
    )
  )
  returning * into v_credit_tx;

  return jsonb_build_object(
    'transfer_id', v_transfer_id,
    'debit_transaction_id', v_debit_tx.id,
    'credit_transaction_id', v_credit_tx.id
  );
end;
$$;

revoke all on function public.create_transfer(
  uuid, uuid, bigint, date, text
) from public;

grant execute on function public.create_transfer(
  uuid, uuid, bigint, date, text
) to authenticated;


drop function if exists public.reverse_transaction(uuid);

create function public.reverse_transaction(
  p_transaction_id uuid
)
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_original public.transactions;
  v_leg public.transactions;
  v_inserted public.transactions;
  v_reversal public.transactions;
  v_direction public.entry_direction;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  -- Leitura inicial sem FOR UPDATE para inspecionar transfer_id antes de adquirir locks,
  -- evitando deadlock caso duas requisicoes concorrentes estornem pernas opostas.
  select *
    into v_original
    from public.transactions t
   where t.id = p_transaction_id
     and t.user_id = v_user_id
     and t.kind <> 'opening_balance'::public.transaction_kind
     and t.kind <> 'reversal'::public.transaction_kind;

  if not found then
    raise exception 'transaction_not_found';
  end if;

  if v_original.transfer_id is not null then
    -- Adquire lock em ordem deterministica (ORDER BY t.id) sobre todas as pernas da transferencia.
    perform 1
      from public.transactions t
     where t.user_id = v_user_id
       and t.transfer_id = v_original.transfer_id
       and t.kind <> 'reversal'::public.transaction_kind
     order by t.id
     for update;

    if not found then
      raise exception 'transaction_not_found';
    end if;

    if exists (
      select 1
        from public.transactions r
        join public.transactions orig
          on orig.id = r.original_transaction_id
       where r.user_id = v_user_id
         and r.kind = 'reversal'::public.transaction_kind
         and orig.user_id = v_user_id
         and orig.transfer_id = v_original.transfer_id
    ) then
      raise exception 'transaction_already_reversed';
    end if;

    for v_leg in
      select *
        from public.transactions t
       where t.user_id = v_user_id
         and t.transfer_id = v_original.transfer_id
         and t.kind <> 'reversal'::public.transaction_kind
       order by t.id
    loop
      v_direction := case
        when v_leg.direction = 'credit'::public.entry_direction
          then 'debit'::public.entry_direction
        else 'credit'::public.entry_direction
      end;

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
        original_transaction_id,
        transfer_id,
        metadata
      )
      values (
        v_user_id,
        v_leg.account_id,
        v_leg.category_id,
        'reversal'::public.transaction_kind,
        v_direction,
        v_leg.amount_cents,
        current_date,
        current_date,
        'Reversão: ' || v_leg.description,
        v_leg.id,
        v_leg.transfer_id,
        jsonb_build_object(
          'source', 'reverse_transaction',
          'reversed_kind', v_leg.kind::text,
          'transfer_id', v_leg.transfer_id,
          'paired_reversal', true
        )
      )
      returning * into v_inserted;

      if v_leg.id = v_original.id then
        v_reversal := v_inserted;
      end if;
    end loop;

    return v_reversal;
  end if;

  -- Releitura com FOR UPDATE para lancamento avulso, garantindo snapshot atualizado e exclusao mutua.
  select *
    into v_original
    from public.transactions t
   where t.id = p_transaction_id
     and t.user_id = v_user_id
     and t.kind <> 'opening_balance'::public.transaction_kind
     and t.kind <> 'reversal'::public.transaction_kind
     for update;

  if not found then
    raise exception 'transaction_not_found';
  end if;

  if exists (
    select 1
      from public.transactions t
     where t.user_id = v_user_id
       and t.original_transaction_id = p_transaction_id
       and t.kind = 'reversal'::public.transaction_kind
  ) then
    raise exception 'transaction_already_reversed';
  end if;

  v_direction := case
    when v_original.direction = 'credit'::public.entry_direction
      then 'debit'::public.entry_direction
    else 'credit'::public.entry_direction
  end;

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
    original_transaction_id,
    metadata
  )
  values (
    v_user_id,
    v_original.account_id,
    v_original.category_id,
    'reversal'::public.transaction_kind,
    v_direction,
    v_original.amount_cents,
    current_date,
    current_date,
    'Reversão: ' || v_original.description,
    v_original.id,
    jsonb_build_object(
      'source', 'reverse_transaction',
      'reversed_kind', v_original.kind::text
    )
  )
  returning * into v_reversal;

  return v_reversal;
end;
$$;

revoke all on function public.reverse_transaction(uuid) from public;
grant execute on function public.reverse_transaction(uuid) to authenticated;

notify pgrst, 'reload schema';
