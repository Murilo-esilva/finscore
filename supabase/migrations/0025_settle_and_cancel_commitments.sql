-- FinScore / Supabase
-- Efetivacao de compromissos (settle_commitment) e cancelamento abrangente (delete_commitment).
-- Dependencias: 0022_enum_extensions_and_schema_prep.sql (enum 'settled' + colunas settled_transaction_id/settled_at).

drop function if exists public.settle_commitment(uuid, uuid, bigint, date, text, uuid);

create function public.settle_commitment(
  p_commitment_id uuid,
  p_account_id uuid default null,
  p_amount_cents bigint default null,
  p_occurred_on date default null,
  p_description text default null,
  p_category_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_commitment public.commitments;
  v_tx public.transactions;
  v_today date;
  v_account_id uuid;
  v_amount_cents bigint;
  v_occurred_on date;
  v_description text;
  v_category_id uuid;
  v_tx_kind public.transaction_kind;
  v_direction public.entry_direction;
  v_expected_nature public.category_nature;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  if p_commitment_id is null then
    raise exception 'commitment_not_found';
  end if;

  -- Lock row for update to prevent concurrent double-settlement.
  -- Works for standalone AND recurring, overdue AND upcoming commitments.
  select *
    into v_commitment
    from public.commitments c
   where c.id = p_commitment_id
     and c.user_id = v_user_id
     for update;

  if not found then
    raise exception 'commitment_not_found';
  end if;

  if v_commitment.status = 'settled'::public.commitment_status
     or v_commitment.settled_transaction_id is not null then
    raise exception 'commitment_already_settled';
  end if;

  if v_commitment.status not in (
    'planned'::public.commitment_status,
    'confirmed'::public.commitment_status
  ) then
    raise exception 'commitment_not_settleable';
  end if;

  v_today := (
    now() at time zone coalesce(
      (select timezone from public.user_preferences where user_id = v_user_id limit 1),
      'America/Sao_Paulo'
    )
  )::date;

  v_account_id := coalesce(p_account_id, v_commitment.account_id);
  v_amount_cents := coalesce(p_amount_cents, v_commitment.amount_cents);
  v_occurred_on := coalesce(p_occurred_on, v_today);
  v_description := nullif(
    trim(coalesce(nullif(trim(p_description), ''), v_commitment.description, '')),
    ''
  );
  v_category_id := coalesce(p_category_id, v_commitment.category_id);

  if v_account_id is null then
    raise exception 'account_required';
  end if;

  if not exists (
    select 1
      from public.accounts a
     where a.id = v_account_id
       and a.user_id = v_user_id
       and a.status = 'active'::public.account_status
  ) then
    raise exception 'account_not_found';
  end if;

  if v_amount_cents is null or v_amount_cents <= 0 then
    raise exception 'amount_must_be_positive';
  end if;

  if v_description is null then
    raise exception 'description_required';
  end if;

  if v_commitment.kind = 'expense'::public.commitment_kind then
    v_tx_kind := 'expense'::public.transaction_kind;
    v_direction := 'debit'::public.entry_direction;
    v_expected_nature := 'expense'::public.category_nature;
  else
    v_tx_kind := 'income'::public.transaction_kind;
    v_direction := 'credit'::public.entry_direction;
    v_expected_nature := 'income'::public.category_nature;
  end if;

  -- Satisfies transactions_expense_check (expenses require category_id and budget_on).
  if v_tx_kind = 'expense'::public.transaction_kind and v_category_id is null then
    raise exception 'category_required_for_expense';
  end if;

  if v_category_id is not null then
    if not exists (
      select 1
        from public.categories c
       where c.id = v_category_id
         and (c.user_id is null or c.user_id = v_user_id)
         and (
           c.archived_at is null
           or (p_category_id is null and c.id = v_commitment.category_id)
         )
    ) then
      raise exception 'category_not_found';
    end if;

    if not exists (
      select 1
        from public.categories c
       where c.id = v_category_id
         and c.nature = v_expected_nature
    ) then
      raise exception 'category_nature_mismatch';
    end if;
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
    metadata
  )
  values (
    v_user_id,
    v_account_id,
    v_category_id,
    v_tx_kind,
    v_direction,
    v_amount_cents,
    v_occurred_on,
    case
      when v_tx_kind = 'expense'::public.transaction_kind then v_occurred_on
      else null
    end,
    v_description,
    jsonb_build_object(
      'source', 'settle_commitment',
      'commitment_id', v_commitment.id
    )
  )
  returning * into v_tx;

  -- Deliberately preserves occurrence_on and recurrence_rule_id to respect standalone/recurrence invariants.
  update public.commitments
     set status = 'settled'::public.commitment_status,
         settled_transaction_id = v_tx.id,
         settled_at = now(),
         updated_at = now()
   where id = v_commitment.id
     and user_id = v_user_id;

  return jsonb_build_object(
    'commitment_id', v_commitment.id,
    'transaction_id', v_tx.id,
    'status', 'settled'
  );
end;
$$;

revoke all on function public.settle_commitment(
  uuid, uuid, bigint, date, text, uuid
) from public;

grant execute on function public.settle_commitment(
  uuid, uuid, bigint, date, text, uuid
) to authenticated;


-- Cancelamento de compromissos: remove restricoes de due_on >= today e recurrence_rule_id IS NULL.
-- O indice unico parcial commitments_recurrence_occurrence_uq (0013/0016) e o ON CONFLICT DO NOTHING
-- em materialize_my_recurrences (0018) garantem que ocorrencias canceladas nao sejam recriadas.
drop function if exists public.delete_commitment(uuid);

create function public.delete_commitment(p_id uuid)
returns public.commitments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_commitment public.commitments;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  update public.commitments
     set status = 'cancelled'::public.commitment_status,
         updated_at = now()
   where id = p_id
     and user_id = v_user_id
     and status in (
       'planned'::public.commitment_status,
       'confirmed'::public.commitment_status
     )
  returning * into v_commitment;

  if not found then
    raise exception 'commitment_not_found_or_not_deletable';
  end if;

  return v_commitment;
end;
$$;

revoke all on function public.delete_commitment(uuid) from public;
grant execute on function public.delete_commitment(uuid) to authenticated;

notify pgrst, 'reload schema';
