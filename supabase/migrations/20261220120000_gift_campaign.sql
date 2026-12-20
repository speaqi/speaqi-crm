-- Newsletter regalo (Natale 2026): chi la riceve, con quale codice, e le risposte lette
-- dall'agente «Risposte newsletter». Solo aggiunte. L'invio lo fa Acumbamail; le risposte
-- arrivano sulla casella Gmail collegata al CRM e si rispondono da lì, dopo l'ok su Telegram.

create table if not exists public.gift_campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign text not null default 'natale-2026' check (campaign ~ '^[a-z0-9-]{3,40}$'),
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$'),
  name text,
  kind text,
  city text,
  website text,
  source text not null,
  entity_id uuid references public.tourism_entities(id) on delete set null,
  exhibitor_id uuid references public.trade_fair_exhibitors(id) on delete set null,
  gift_code text,
  gift_link text check (gift_link is null or gift_link ~ '^https://'),
  status text not null default 'ready'
    check (status in ('ready', 'sent', 'replied', 'call', 'not_interested', 'unsubscribed', 'bounced')),
  sent_at timestamptz,
  last_reply_at timestamptz,
  reply_count int not null default 0,
  contact_id uuid references public.contacts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, campaign, email)
);
create unique index if not exists gift_campaign_recipients_code_unique
  on public.gift_campaign_recipients(user_id, campaign, gift_code) where gift_code is not null;
create index if not exists gift_campaign_recipients_status_idx
  on public.gift_campaign_recipients(user_id, campaign, status);

create table if not exists public.gift_campaign_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references public.gift_campaign_recipients(id) on delete cascade,
  inbound_gmail_id text not null,
  inbound_thread_id text,
  inbound_rfc_id text,
  inbound_from text,
  inbound_subject text,
  inbound_text text,
  inbound_at timestamptz,
  kind text not null check (kind in ('wants_call', 'question', 'interested', 'not_interested', 'unsubscribe', 'auto_reply', 'bounce', 'other')),
  phone text,
  read_by text not null default 'rules' check (read_by in ('model', 'rules')),
  reply_subject text,
  reply_text text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'sent', 'rejected', 'failed', 'unknown', 'skipped', 'no_reply')),
  output_id uuid,
  approved_at timestamptz,
  sent_at timestamptz,
  gmail_message_id text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, inbound_gmail_id)
);
create index if not exists gift_campaign_messages_status_idx on public.gift_campaign_messages(user_id, status);

-- Messaggi della casella già guardati (anche quelli che non c'entrano), per non riscaricarli.
create table if not exists public.gift_campaign_inbox_seen (
  user_id uuid not null references auth.users(id) on delete cascade,
  gmail_id text not null,
  matched boolean not null default false,
  seen_at timestamptz not null default now(),
  primary key (user_id, gmail_id)
);

-- Lettura dei siti per trovare l'email d'ufficio: un tentativo per ente o espositore.
create table if not exists public.email_enrichment_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  target text not null check (target in ('entity', 'exhibitor')),
  target_id uuid not null,
  checked_at timestamptz not null default now(),
  email text,
  error text,
  primary key (user_id, target, target_id)
);

alter table public.gift_campaign_recipients enable row level security;
alter table public.gift_campaign_messages enable row level security;
alter table public.gift_campaign_inbox_seen enable row level security;
alter table public.email_enrichment_attempts enable row level security;

drop policy if exists gift_campaign_recipients_owner_read on public.gift_campaign_recipients;
create policy gift_campaign_recipients_owner_read on public.gift_campaign_recipients for select using (auth.uid() = user_id);
drop policy if exists gift_campaign_messages_owner_read on public.gift_campaign_messages;
create policy gift_campaign_messages_owner_read on public.gift_campaign_messages for select using (auth.uid() = user_id);
drop policy if exists email_enrichment_attempts_owner_read on public.email_enrichment_attempts;
create policy email_enrichment_attempts_owner_read on public.email_enrichment_attempts for select using (auth.uid() = user_id);
