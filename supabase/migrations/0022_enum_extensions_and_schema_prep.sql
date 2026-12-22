-- FinScore / Supabase
-- Extensao defensiva de enums e colunas preparatorias para transferencias,
-- edicao de lancamentos e efetivacao de compromissos.
-- Nota: nenhum statement abaixo referencia os novos valores de enum adicionados acima
-- para evitar erro PostgreSQL 55P04 na mesma transacao.

alter type public.transaction_kind add value if not exists 'transfer';
alter type public.commitment_status add value if not exists 'settled';

alter table public.transactions
  add column if not exists transfer_id uuid;

alter table public.transactions
  add column if not exists updated_at timestamptz default now();

create index if not exists transactions_transfer_id_idx
  on public.transactions (transfer_id)
  where transfer_id is not null;

create index if not exists transactions_original_transaction_id_idx
  on public.transactions (original_transaction_id)
  where original_transaction_id is not null;

alter table public.commitments
  add column if not exists settled_transaction_id uuid references public.transactions(id) on delete set null;

alter table public.commitments
  add column if not exists settled_at timestamptz;

create index if not exists commitments_settled_transaction_id_idx
  on public.commitments (settled_transaction_id)
  where settled_transaction_id is not null;

notify pgrst, 'reload schema';
