# FinScore

Aplicativo web de **controle financeiro pessoal** com **Score Financeiro (0–100)**, gestão de contas, lançamentos (despesas, receitas e transferências entre contas), planejamento de compromissos com recorrências, relatórios gráficos e suporte a instalação como **PWA**.

- **Aplicação publicada (GitHub Pages)**: https://murilo-esilva.github.io/finscore/
- **Arquitetura**: frontend estático **zero-build** em HTML5 + CSS3 + JavaScript ES Modules nativos, integrado ao **Supabase** (Auth, PostgreSQL, Row Level Security e RPCs `SECURITY DEFINER`).

---

## Stack Tecnológica

- **Frontend**:
  - HTML5 semântico (`index.html` + `pages/*.html`)
  - CSS3 com design tokens claro/escuro calibrados (`css/variables.css`, `css/style.css`)
  - Tailwind CSS (Play CDN) e Lucide Icons (CDN)
  - Chart.js v4 (CDN, utilizado nos gráficos da tela de Relatórios)
  - Google Fonts: `Space Grotesk`, `Inter` e `JetBrains Mono` (`tabular-nums` para valores financeiros)
  - ES Modules nativos (`type="module"`) sem etapa de empacotamento e sem query strings `?v=...` divergentes
- **PWA**:
  - `manifest.json` na raiz com caminhos relativos (`start_url: "./"`, `scope: "./"`)
  - Ícones vetoriais e rasterizados em `assets/icons/` (`icon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`)
- **Backend**:
  - Supabase JS v2 (`https://esm.sh/@supabase/supabase-js@2`)
  - Supabase Auth (e-mail/senha, cadastro e recuperação de senha)
  - PostgreSQL com Row Level Security (`user_id = auth.uid()`) e RPCs `SECURITY DEFINER` versionadas via Supabase CLI (`supabase/migrations/`)

---

## Telas e Funcionalidades

| Tela | Arquivo | Principais Recursos |
| --- | --- | --- |
| **Login e Cadastro** | `index.html` | Autenticação por e-mail/senha, criação de conta, envio de recuperação de senha e alternância de tema claro/escuro. |
| **Dashboard** | `pages/dashboard.html` | Checklist guiado de primeiros passos, **FinScore real (0–100)** com detalhamento dos 4 pilares (folga de caixa em 30 dias, taxa de economia no mês, compromissos em dia e proporção essenciais × não essenciais), KPIs principais, bloco de compromissos **Em atraso** com ação rápida (Pagar/Receber ou Cancelar), fluxo diário do mês, resumo de contas, próximos compromissos e previsão de 30 dias. |
| **Contas** | `pages/accounts.html` | Cadastro, edição e exclusão/arquivamento de contas (`checking`, `cash`, `savings`, `investment`, `credit_card`) com saldo calculado via RPC, cor personalizada, flags `include_in_cash` / `include_in_net_worth` e atalho rápido para transferência. |
| **Lançamentos** | `pages/expenses.html` | Registro de despesas, receitas e transferências entre contas (débito/crédito pareados via `transfer_id`), edição direta de lançamentos realizados (`update_transaction`), estorno seguro (incluindo estorno pareado de transferências), filtros e efetivação rápida de compromissos futuros. |
| **Planejamento** | `pages/planning.html` | Bloco destacado de compromissos **Em atraso** no topo, próximos compromissos com modal pré-preenchido de efetivação (`settle_commitment`), cancelamento de compromissos vencidos ou ocorrências individuais de recorrências e gestão de regras de recorrência (semanal, mensal e anual). |
| **Relatórios** | `pages/reports.html` | Gráficos interativos com Chart.js v4 e seletor de período: despesas e receitas por categoria (rosca + ranking percentual), evolução mensal (6/12 meses: entradas × saídas × resultado), Essenciais × Não essenciais, projeção de caixa (30/60/90 dias) e exportação CSV. |
| **Categorias** | `pages/categories.html` | Gestão das 16 categorias de sistema e categorias personalizadas, marcação de essencialidade em despesas, busca, filtros, arquivamento e exclusão inteligente. |
| **Perfil** | `pages/profile.html` | Edição de dados do usuário (nome de exibição, salário mensal, meta de orçamento mensal e objetivo de economia) sincronizados com Supabase Auth e tabela `public.profiles`. |
| **Configurações** | `pages/settings.html` | Preferência de tema (claro / escuro / sistema) e configurações reais salvas em `public.user_preferences` (horizonte de projeção de recorrências, fuso horário e moeda), além de recuperação de senha e saída da conta. |

**Navegação Unificada**:
- **Desktop**: Sidebar lateral + barra superior com **Command Palette (`Ctrl+K` / `Cmd+K`)** para buscar lançamentos, compromissos, contas, categorias, páginas e ações rápidas ("Novo lançamento", "Nova transferência", "Nova conta").
- **Mobile**: **Bottom Navigation Bar** com botão central `+` para lançamento rápido global (Despesa, Receita ou Transferência) a partir de qualquer tela.

---

## Arquitetura do Backend (Supabase)

A integração com o Supabase está concentrada em dois módulos de núcleo:

- **`src/core/supabase/config.js`**: exporta `SUPABASE_URL` e `SUPABASE_ANON_KEY` (chave pública `publishable`/anon). Como o GitHub Pages serve apenas arquivos estáticos sem variáveis de ambiente em tempo de execução, a segurança dos dados depende exclusivamente do isolamento no banco via **RLS** e **RPCs autenticadas**.
- **`src/core/supabase/client.js`**: instancia o cliente Supabase JS v2 com `persistSession: true`, `autoRefreshToken: true` e `detectSessionInUrl: true`, além do helper `exigirSupabase()`.

**Padrão de Segurança no PostgreSQL**:
- **Leituras diretas**: protegidas por políticas de Row Level Security (`user_id = auth.uid()`) nas tabelas `transactions`, `categories`, `commitments`, `recurrence_rules`, `profiles` e `user_preferences`.
- **Escritas, validações e cálculos críticos**: centralizados em RPCs `SECURITY DEFINER` com `SET search_path = public`, `REVOKE ALL ... FROM public` e `GRANT EXECUTE ... TO authenticated`.

---

## Migrations SQL (`0001`–`0026`) e `supabase db push`

Todas as evoluções de banco estão versionadas em `supabase/migrations/` no padrão do **Supabase CLI**:

- **`0001`–`0003`**: RPCs iniciais de contas, unicidade de nome ativo por usuário (`accounts_active_name_unique`), listagem e ajuste de saldo inicial.
- **`0004`–`0005`**: criação de lançamentos realizados (`create_transaction`) e compromissos futuros (`create_commitment`).
- **`0006`, `0008`–`0012`**: CRUD de categorias, seed das 16 categorias padrão de sistema, prevenção de duplicidade e arquivamento/exclusão segura.
- **`0007`**: estorno de lançamentos (`reverse_transaction`).
- **`0013`–`0019`**: regras de recorrência, materialização idempotente (`materialize_my_recurrences`), RLS em `recurrence_rules`, CRUD de planejamento e suporte a `ends_on`.
- **`0020`–`0021`**: CRUD completo de contas, cálculo de saldos (`list_my_accounts_with_balance`) e ajuste de compromissos avulsos.
- **`0022_enum_extensions_and_schema_prep.sql`**: extensão defensiva dos enums (`transaction_kind` com `'transfer'` e `commitment_status` com `'settled'`) e adição de colunas/índices preparatórios (`transactions.transfer_id`, `transactions.updated_at`, `commitments.settled_transaction_id`, `commitments.settled_at`).
- **`0023_create_account_full_fields.sql`**: remoção das sobrecargas antigas de `create_account` (7 parâmetros de `0001` e 5 parâmetros de `0003`) e nova `create_account` salvando `include_in_cash`, `include_in_net_worth` e `color` na criação (forçando `include_in_cash = false` para `credit_card`).
- **`0024_update_transaction_and_transfers.sql`**: edição direta de lançamentos (`update_transaction`, bloqueando `opening_balance`, `reversal`, `transfer` e lançamentos já estornados), transferências pareadas (`create_transfer`) e estorno atômico do par de transferência + metadado `reversed_kind` em `reverse_transaction`.
- **`0025_settle_and_cancel_commitments.sql`**: efetivação de compromissos futuros ou vencidos em transações reais (`settle_commitment`) e atualização de `delete_commitment` para permitir cancelar também compromissos vencidos e ocorrências individuais de recorrências.
- **`0026_profiles_and_user_preferences.sql`**: criação da tabela `public.profiles`, garantia defensiva da tabela `public.user_preferences` (`timezone`, `projection_horizon_months`, `currency`, `theme`, `updated_at`), políticas RLS e RPCs `get_my_profile`, `upsert_my_profile`, `get_my_preferences` e `upsert_my_preferences`.

### Como aplicar as migrations no Supabase

```bash
supabase login
supabase link --project-ref <SEU_PROJECT_REF>
supabase db push
```

> **Notas importantes**:
> 1. As migrations `0001`–`0026` assumem o schema base inicial já provisionado no projeto Supabase.
> 2. Caso o banco original possua algum trigger `BEFORE UPDATE` bloqueando atualizações em `public.transactions`, verifique antes de usar a edição direta (`update_transaction`) executando no SQL Editor do Supabase:
>    ```sql
>    select tgname, pg_get_triggerdef(oid)
>      from pg_trigger
>     where tgrelid = 'public.transactions'::regclass
>       and not tgisinternal;
>    ```

---

## Estrutura de Diretórios

```text
finscore/
├── index.html                          # Login e Cadastro
├── manifest.json                       # Web App Manifest (PWA)
├── README.md                           # Documentação do projeto
├── assets/
│   └── icons/                          # Ícones PWA (icon.svg, 192px, 512px, apple-touch-icon)
├── css/
│   ├── variables.css                   # Design tokens (claro e escuro)
│   └── style.css                       # Estilos globais, modais, navegação e responsividade
├── components/
│   ├── commandPalette.js               # Busca global e ações rápidas (Ctrl+K)
│   ├── loader.js                       # Loaders e skeletons
│   ├── mobileNav.js                    # Bottom Navigation Bar + botão central '+'
│   ├── modal.js                        # Modal genérico e confirmações customizadas
│   ├── navbar.js                       # Barra superior (desktop e mobile)
│   ├── quickEntryModal.js              # Modal global de Despesa / Receita / Transferência
│   ├── settleModal.js                  # Modal pré-preenchido de efetivação de compromisso
│   ├── sidebar.js                      # Menu lateral (desktop e drawer mobile)
│   └── toast.js                        # Notificações toast
├── js/
│   ├── app.js                          # Bootstrap autenticado das páginas internas
│   └── modules/
│       ├── accounts.js                 # Lógica da tela de Contas
│       ├── auth.js                     # Lógica de Login e Cadastro
│       ├── categories.js               # Lógica da tela de Categorias
│       ├── charts.js                   # Relatórios, gráficos Chart.js e exportação CSV
│       ├── dashboard.js                # Lógica do Dashboard
│       ├── expenses.js                 # Lógica da tela de Lançamentos
│       ├── planning.js                 # Lógica de Planejamento e Recorrências
│       ├── profile.js                  # Lógica do Perfil (Supabase)
│       ├── score.js                    # Motor de cálculo do FinScore (0–100)
│       ├── settings.js                 # Lógica de Configurações e Preferências
│       └── utils.js                    # Formatação, datas locais, escape HTML, tema e erros
├── pages/
│   ├── accounts.html
│   ├── categories.html
│   ├── dashboard.html
│   ├── expenses.html
│   ├── planning.html
│   ├── profile.html
│   ├── reports.html
│   └── settings.html
├── services/
│   ├── accountService.js
│   ├── authService.js
│   ├── categoryService.js
│   ├── dashboardService.js
│   ├── expenseService.js
│   ├── planningService.js
│   ├── preferencesService.js
│   ├── profileService.js
│   └── reportService.js
├── src/
│   └── core/
│       └── supabase/
│           ├── client.js               # Instância Supabase JS v2
│           └── config.js               # URL e chave publishable/anon do projeto
└── supabase/
    └── migrations/
        ├── 0001..0021_*.sql            # Migrations existentes
        ├── 0022_enum_extensions_and_schema_prep.sql
        ├── 0023_create_account_full_fields.sql
        ├── 0024_update_transaction_and_transfers.sql
        ├── 0025_settle_and_cancel_commitments.sql
        └── 0026_profiles_and_user_preferences.sql
```

---

## Como Rodar Localmente

Como o FinScore usa ES Modules nativos, **não abra os arquivos diretamente via `file://`** — utilize um servidor HTTP local na raiz do repositório:

```bash
# Opção 1 (Node.js)
npx serve .

# Opção 2 (Python 3)
python3 -m http.server 8080
```

Depois, acesse `http://localhost:8080/` (ou a porta informada pelo `serve`).

- Para apontar para um projeto Supabase próprio, atualize `SUPABASE_URL` e `SUPABASE_ANON_KEY` em `src/core/supabase/config.js` e execute `supabase db push`.
- **Recuperação de senha**: o link de redirecionamento usa URL relativa dinâmica, funcionando tanto em `http://localhost:8080/` quanto em `https://murilo-esilva.github.io/finscore/`. Lembre-se de cadastrar as URLs permitidas em **Authentication → URL Configuration → Redirect URLs** no painel do Supabase.

---

## Deploy no GitHub Pages

- O site é publicado diretamente a partir de uma branch estática em `https://murilo-esilva.github.io/finscore/`, sem etapa de build.
- Todas as rotas internas, assets e o `manifest.json` (`start_url: "./"`, `scope: "./"`) usam caminhos relativos compatíveis com o subcaminho `/finscore/`.
- **Fluxo de desenvolvimento**: as evoluções são desenvolvidas e validadas na branch `feat/ux-redesign-v2` (criada a partir de `front/dashboard-v1`) antes da mesclagem na branch publicada.

---

## Notas Técnicas e Convenções

- **Valores monetários em centavos (`bigint`)**: todos os saldos, valores de transações, compromissos e metas são armazenados e calculados em centavos inteiros para eliminar erros de ponto flutuante.
- **Datas civis (`YYYY-MM-DD`)**: datas sem horário são manipuladas e formatadas localmente sem conversão implícita para UTC, evitando deslocamento de dia por fuso horário.
- **Módulos sem `?v=...`**: os imports ES Modules não utilizam query strings de cache-busting divergentes, garantindo que caches compartilhados em memória (`accountService.js`, `categoryService.js`) permaneçam únicos por aba.
