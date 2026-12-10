-- Wine Project: demo generica e collaboratore che richiama.
-- Solo aggiunte. Il codice funziona anche prima di questa migration
-- (legge le colonne con un ripiego), ma senza non si salvano le scelte.

alter table public.wine_project_automation_settings
  add column if not exists demo_mode text not null default 'generic',
  add column if not exists lead_responsible text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'wine_project_automation_settings_demo_mode_check'
  ) then
    alter table public.wine_project_automation_settings
      add constraint wine_project_automation_settings_demo_mode_check
      check (demo_mode in ('generic', 'speaqi'));
  end if;
end $$;

comment on column public.wine_project_automation_settings.demo_mode is
  'generic = il pulsante delle email apre la demo generica nel CRM (/cantina/<token>) con il modulo «Richiamatemi»; speaqi = la demo personalizzata su speaqi.com (lettura del sito della cantina).';
comment on column public.wine_project_automation_settings.lead_responsible is
  'Nome del membro del team (team_members.name) a cui vanno le cantine che chiedono di essere richiamate.';
