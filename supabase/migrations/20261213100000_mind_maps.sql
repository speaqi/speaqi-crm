-- Mappa mentale del titolare (/mindmap).
--
-- Un documento per proprietario: l'albero dei progetti (titolo, nota, stato,
-- scadenza) in `nodes`. `version` sale a ogni salvataggio, così una scheda
-- vecchia non sovrascrive una modifica più recente (409).
--
-- Solo additiva: nessun dato esistente viene toccato.
create table if not exists public.mind_maps (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  nodes jsonb not null default '[]'::jsonb check (jsonb_typeof(nodes) = 'array'),
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.mind_maps enable row level security;

drop policy if exists "mind_maps_owner_read" on public.mind_maps;
create policy "mind_maps_owner_read" on public.mind_maps
  for select using (user_id = auth.uid());

comment on table public.mind_maps is
  'Mappa mentale del titolare (/mindmap): albero dei progetti con stato e scadenze. Scritture solo dal service role.';
