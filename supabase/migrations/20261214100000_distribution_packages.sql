-- Agente Distribuzione: terza proposta, pacchetti di guide a prezzo da operatore per tour
-- operator, DMC e agenzie italiane (listino in src/lib/guide-packages.ts). Solo aggiunte.
alter table public.distribution_outreach drop constraint if exists distribution_outreach_offer_check;
alter table public.distribution_outreach add constraint distribution_outreach_offer_check
  check (offer in ('resale','abroad','packages'));
