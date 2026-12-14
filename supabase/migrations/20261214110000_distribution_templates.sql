-- Testi delle email dell'Agente Distribuzione modificabili dal CRM (Marketing → Email ai partner).
-- Ogni salvataggio è una versione nuova; al più una attiva per proposta, lingua e tappa. Senza
-- versione attiva vale il testo standard del codice. Ogni email ricorda la versione usata, così
-- si contano invii e risposte per versione. Solo aggiunte.
create table if not exists public.distribution_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  offer text not null check (offer in ('packages')),
  language text not null check (language in ('it','en')),
  step int not null check (step between 1 and 3),
  version int not null check (version >= 1),
  subject text check (subject is null or char_length(subject) <= 150),
  body text not null check (char_length(body) between 1 and 4000),
  note text check (note is null or char_length(note) <= 500),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  unique (user_id, offer, language, step, version)
);
create unique index if not exists distribution_templates_one_active
  on public.distribution_templates (user_id, offer, language, step) where active;

alter table public.distribution_templates enable row level security;
drop policy if exists distribution_templates_read on public.distribution_templates;
create policy distribution_templates_read on public.distribution_templates for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.distribution_templates from anon, authenticated;

alter table public.distribution_outreach_messages
  add column if not exists template_id uuid references public.distribution_templates(id) on delete set null;
create index if not exists distribution_outreach_messages_template_idx
  on public.distribution_outreach_messages (template_id) where template_id is not null;
