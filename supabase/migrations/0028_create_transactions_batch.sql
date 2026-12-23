-- FinScore / Supabase
-- Importação de lançamentos em lote (1 único round-trip HTTP).
-- Processa cada item em subtransação para que um item inválido não
-- impeça os demais de serem gravados.

drop function if exists public.create_transactions_batch(uuid, jsonb);

create function public.create_transactions_batch(
  p_account_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_item jsonb;
  v_index integer := 0;
  v_inserted integer := 0;
  v_failed integer := 0;
  v_errors jsonb := '[]'::jsonb;
  v_kind public.transaction_kind;
  v_direction public.entry_direction;
  v_amount bigint;
  v_occurred_on date;
  v_description text;
  v_category_id uuid;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  if p_account_id is null then
    raise exception 'account_required';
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

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'invalid_batch_payload';
  end if;

  if jsonb_array_length(p_items) > 500 then
    raise exception 'batch_limit_exceeded';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_index := v_index + 1;
    begin
      if lower(coalesce(v_item->>'type', '')) = 'income' then
        v_kind := 'income'::public.transaction_kind;
        v_direction := 'credit'::public.entry_direction;
      elsif lower(coalesce(v_item->>'type', '')) = 'expense' then
        v_kind := 'expense'::public.transaction_kind;
        v_direction := 'debit'::public.entry_direction;
      else
        raise exception 'invalid_transaction_type';
      end if;

      v_amount := abs(coalesce((v_item->>'amount_cents')::bigint, 0));
      if v_amount <= 0 then
        raise exception 'amount_must_be_positive';
      end if;

      v_occurred_on := (v_item->>'occurred_on')::date;
      if v_occurred_on is null then
        raise exception 'transaction_date_required';
      end if;

      v_description := nullif(trim(coalesce(v_item->>'description', '')), '');
      if v_description is null then
        raise exception 'description_required';
      end if;

      v_category_id := nullif(trim(coalesce(v_item->>'category_id', '')), '')::uuid;
      if v_kind = 'expense'::public.transaction_kind and v_category_id is null then
        raise exception 'category_required_for_expense';
      end if;

      if v_category_id is not null and not exists (
        select 1
          from public.categories c
         where c.id = v_category_id
           and c.archived_at is null
           and (c.user_id is null or c.user_id = v_user_id)
           and c.nature = case
             when v_kind = 'expense'::public.transaction_kind then 'expense'::public.category_nature
             else 'income'::public.category_nature
           end
      ) then
        raise exception 'category_nature_mismatch';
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
        p_account_id,
        v_category_id,
        v_kind,
        v_direction,
        v_amount,
        v_occurred_on,
        v_occurred_on,
        left(v_description, 180),
        jsonb_build_object('source', 'statement_import')
      );

      v_inserted := v_inserted + 1;
    exception when others then
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_array(
        jsonb_build_object(
          'index', v_index - 1,
          'error', sqlerrm
        )
      );
    end;
  end loop;

  return jsonb_build_object(
    'inserted', v_inserted,
    'failed', v_failed,
    'errors', v_errors
  );
end;
$$;

revoke all on function public.create_transactions_batch(uuid, jsonb) from public;
grant execute on function public.create_transactions_batch(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
