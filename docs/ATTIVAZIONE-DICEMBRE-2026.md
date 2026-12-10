# Ripartire in automatico — dicembre 2026

Cosa fare, in ordine, per avere ogni giorno: backup, email ai partner di
Tourism Intelligence (Agente Distribuzione) e lead generation Wine per Vinitaly.
Ogni passo dice dove si fa e come si controlla che ha funzionato.

## 0. Deploy

1. Unire il branch con: backup per chiave, demo generica Wine, riquadro Distribuzione.
2. **Prima le migration, poi il codice** (Supabase → SQL, o `supabase migration up`):
   - `20261125124105_distribution_outreach.sql`
   - `20261126155013_partner_profiles.sql`
   - `20261127154008_distribution_abroad.sql`
   - `20261210100000_wine_generic_demo.sql` (nuova, solo aggiunte)
3. Deploy del CRM su Railway.

Controllo: `select version from supabase_migrations.schema_migrations order by version desc limit 5;`

## 1. Backup

Niente da configurare: gira alle 3 se `backup` è fra i job. Controllo la mattina dopo:

```sql
select slot, status, summary from automation_job_runs where job = 'backup' order by slot desc limit 3;
```

Deve dire `ok` e la copia R2 `ok`. Se fallisce, l'errore ora si legge (prima era `[object Object]`).

## 2. Variabili su Railway (servizio `speaqi-crm`)

| Variabile | Valore |
|---|---|
| `AUTOMATION_SCHEDULER_ENABLED` | `true` |
| `AUTOMATION_SCHEDULER_JOBS` | `backup,office-distribution,distribution-outreach,wine-project,replies,followups` |
| `DISTRIBUTION_SEND_ENABLED` | `true` (finché non è `true` le email approvate non partono) |
| `DISTRIBUTION_FROM_EMAIL` | `info@speaqi.com` |
| `DISTRIBUTION_DAILY_SEND_CAP` | `20` per partire |

`wine-project` fa arruolamento, invio, aperture/click e risposte delle cantine;
`replies` legge le risposte Gmail; `followups` le scadenze. Gli invii veri Wine
restano comunque dietro l'interruttore in pagina (punto 4).

## 3. Tourism Intelligence — Agente Distribuzione

1. **Gmail**: in Impostazioni il titolare deve avere collegato la casella da cui
   si scrive. `info@speaqi.com` dev'essere quella casella o un suo alias «Invia
   come» verificato in Gmail. Se non lo è, l'agente si ferma e lo dice su Telegram.
2. **Accendere** l'agente: `/ufficio` → Squadra → Distribuzione → interruttore.
3. **Pilota** (prima settimana): ogni mattina alle 8:10 arrivano su Telegram e in
   «Aspetta te» le email del giorno (5 primi contatti + promemoria) con
   «✅ Approva e invia». Partono nell'orario d'ufficio del destinatario.
4. Dopo una settimana di testi buoni: in `/ufficio/agenti` → Distribuzione →
   impostazioni `{"autopilot": true, "daily_new": 10}`. Da lì parte da solo.

Controllo: la scheda dell'agente in Squadra ora mostra inviate oggi, da approvare,
risposte, non recapitate e **cosa blocca** (agente spento, invio spento, job
mancanti, migration). Se alle 8:10 l'agente è spento o senza budget arriva un
avviso su Telegram.

## 4. Wine — lead generation per Vinitaly

Il pulsante delle email ora apre una **demo generica** nel CRM
(`crm.speaqi.com/cantina/<link firmato>`): una cantina vera che usa Speaqi
(San Salvatore 1988) e il modulo «Richiamatemi». Non dipende più da speaqi.com.

1. `/impostazioni/wine-project` → «Pulsante delle email»: **Demo generica**.
2. «Chi richiama le cantine interessate»: scegliere il collaboratore. Le cantine
   che lasciano il numero vanno a lui (responsabile del contatto), in pipeline
   come Interested, con la chiamata e l'avviso su Telegram.
3. Rileggere le 5 email (i testi nuovi non promettono più «la vostra cantina è
   pronta»). I testi salvati che lo promettevano sono tornati ai nuovi.
4. Le cantine: lista Acumbamail con l'etichetta `wine-project` (o import CSV con
   tag evento `wine-project`). Ogni giorno ne entrano in sequenza fino a
   «arruolamenti al giorno» (30 di default).
5. Quando i testi vanno bene: interruttore **«Invio email reali»** acceso.

Controllo: i riquadri in cima a `/impostazioni/wine-project` (inviate, aperture,
click, form) e in «Chi ha reagito» il filtro «Form compilato».

## Cosa resta a mano

- Rileggere su un telefono vero la pagina `/cantina/...` dopo il deploy.
- Tetto giornaliero Wine (100) e Distribuzione (20): alzarli solo dopo i primi giorni senza disiscrizioni anomale.
