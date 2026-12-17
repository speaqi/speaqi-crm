-- To Do: area «Two Buttons» accanto a Speaqi, Personale e Altro.
-- Allarga solo il vincolo: nessun dato esistente viene toccato.
alter table public.tasks drop constraint if exists tasks_area_check;
alter table public.tasks
  add constraint tasks_area_check check (area in ('speaqi', 'twobuttons', 'personale', 'altro'));
