# Speaqi — stato ufficiale e piano per l'automazione completa

**Data: 19 dicembre 2026, aggiornato il 20 dicembre 2026.** Questo è il documento di riferimento su cosa esiste, cosa gira davvero in produzione e in che ordine si accende il resto. Sostituisce come punto di partenza i documenti elencati al §2 come «storici».

I numeri del §3 sono letti dal database di produzione e da Railway il 19/12/2026. I valori delle variabili su Railway non sono leggibili da fuori (solo i nomi): dove lo stato di un interruttore è dedotto, è scritto.

---

## 1. In breve

- **Il sistema è costruito, ma quasi niente gira da solo.** Il pianificatore del CRM fa partire tre job su trentadue: il backup, il giro dell'Agente Distribuzione e il suo invio. L'Agente Distribuzione è spento, quindi il giro viene saltato ogni mattina.
- **Nessuna email ai partner è mai partita.** Le tabelle dei contatti partner sono vuote, i profili dei partner non sono mai stati calcolati.
- **L'Ufficio ha lavorato solo su comando.** 141 ordini al Direttore dal 24/10 al 16/12, quasi tutti da Telegram; uno su quattro è fallito. 47 uscite aspettano ancora una decisione.
- **Il materiale c'è.** 25.478 enti in Tourism Intelligence, 10 guide online, 45 città in StudioMap, 14.376 espositori di fiera.
- **Per partire con le email mancano sei cose**, tutte piccole (§6). Si fanno in due o tre giorni.
- **Data consigliata**: prerequisiti dal 21 al 23 dicembre, prime email in pilota giovedì 7 gennaio 2027, invio senza approvazione da lunedì 18 gennaio (§7).

---

## 2. La documentazione: cosa vale e cosa è storia

Tre repository, circa 500 file Markdown. La regola: **`CLAUDE.md` di ogni repository è la descrizione ufficiale del codice**; questo documento è la descrizione ufficiale dello stato e del piano. Il resto si legge solo per il motivo indicato.

### CRM (`speaqi-crm/docs`)

| Documento | Stato | A cosa serve |
|---|---|---|
| `CLAUDE.md` (radice) | **Ufficiale** | Ogni funzione del CRM e dell'Ufficio, con regole e limiti |
| `STATO-E-PIANO-AUTOMAZIONE.md` | **Ufficiale** | Questo documento |
| `DIRETTORE-COMANDI.md` | **Ufficiale** | Cosa si può chiedere al Direttore |
| `UFFICIO-OPERATING-GUIDE.md` | **Ufficiale** | Come si usa l'Ufficio giorno per giorno |
| `ATTIVAZIONE-DICEMBRE-2026.md` | Valido, superato dal §7 | Passi per accendere backup, Distribuzione e Wine |
| `UFFICIO-OPPORTUNITA.md` | Valido | Piano delle opportunità: fasi A e B fatte, C/D/E da fare |
| `UFFICIO-SALA-CONTROLLO.md` | Valido | Operazioni città ancora da collegare |
| `UFFICIO-LAVORI.md` | Valido | Progetto del registro dei lavori persistenti |
| `GUIDES-DISTRIBUTION.md`, `SPEAQI-BUSINESS-MODEL.md`, `SPEAQI-REVOPS.md`, `BUSINESS-OS.md` | Valido | Modello commerciale e distribuzione delle guide |
| `TELEGRAM-TODO.md`, `FIERE-TRE-EMAIL.md`, `HOSPITALITY-CAMPAIGN.md`, `LEADOCEAN-EXPLORER.md` | Valido | Guide di singole funzioni |
| `AGENTI-UFFICIO.md`, `AGENTI-06/07/09/12.md` | Storico | I prompt con cui sono nati gli agenti |
| `AGENTI-STATO.md` | **Superato** | Parla di PR di ottobre non ancora unite: lo sono |
| `UFFICIO-ANALISI-2026-10-23.md`, `UFFICIO-AUDIT-2026-10-24.md`, `UFFICIO-RELEASE-2026-10-25.md`, `UFFICIO-TEST-REPORT.md`, `AI-SYSTEM-AUDIT.md`, `COMMERCIAL-PROPOSALS-AUDIT.md` | Storico | Audit e rilasci di ottobre: le correzioni sono nel codice |
| `AUTOMAZIONE-CRM-N8N.md` | **Superato** | n8n è stato tolto a ottobre: ora c'è il pianificatore interno |
| `WHATSAPP-OPENWA.md` | **Superato** | Le notifiche escono su Telegram |

### StudioMap (`studiomap/docs`)

| Documento | Stato | A cosa serve |
|---|---|---|
| `CLAUDE.md`, `AGENTS.md` | **Ufficiale** | Pipeline delle città, bridge dell'Ufficio, costi |
| `city-production-workflow.md`, `city-completion.md`, `city-preparation.md` | **Ufficiale** | Come nasce una città |
| `transport.md`, `events-catalog.md`, `speaqi-import.md`, `speaqi-itinerari.md`, `lancio.md` | Valido | Singole funzioni |
| `audit-2026-10-05.md`, `release-readiness-2026-10-09.md`, `city-discovery-tracker-2026-10-09.md`, `vienna-pilot.md`, `archive/` | Storico | Audit e prove di ottobre |

### Speaqi (`speaqi/docs`)

| Documento | Stato | A cosa serve |
|---|---|---|
| `CLAUDE.md` e `docs/claude/*.md` | **Ufficiale** | Mappe, acquisti, traduzioni, analytics, SEO, partner, eventi |
| `partner-b2b-portal.md`, `studiomap-route-contract.md`, `events-refresh.md` | Valido | Contratti fra i sistemi |
| `archive/`, `sessions/`, `audits/`, `experiments/` | Storico | Non descrivono lo stato attuale |

**Regola da qui in avanti**: una funzione nuova si descrive nel `CLAUDE.md` del suo repository; un cambio di stato in produzione (un agente acceso, un job aggiunto) si scrive al §3 di questo documento, con la data.

---

## 3. Stato reale in produzione (19/12/2026)

### 3.1 Cosa gira da solo

Il pianificatore è acceso, ma con un elenco di tre job (dedotto dalle corse registrate in `automation_job_runs`):

| Job | Corse negli ultimi 14 giorni | Esito |
|---|---|---|
| `backup` (alle 3) | 14 | Riuscito ogni notte |
| `distribution-outreach` (ogni 15 minuti) | 1.344 | Riuscito, ma non ha niente da inviare |
| `office-distribution` (feriali 8:10) | 10 | **Saltato: agente spento** |

Tutti gli altri job non partono: follow-up, risposte Gmail, Wine, campagne, riepilogo notifiche, stato SDI delle fatture, manutenzione, e tutti i job degli agenti dell'Ufficio (Direttore, Finanza, Lingue, Presentazioni, Arricchimento, Eventi, Novità, Qualità mappe, My Maps, Commerciale, Social, Pulizia). `office-work` (registro dei lavori) ha girato solo il 25-26 ottobre.

### 3.2 Agenti dell'Ufficio

16 agenti registrati, 191 corse dal 24/10 al 18/12: 160 riuscite, 14 fallite, 17 saltate. Spesa registrata in tutto: **1,94 €**.

| Agente | Acceso | Corse | Ultima | Nota |
|---|---|---|---|---|
| Direttore | sì | 145 | 16/12 | Solo su ordine: il piano del mattino non parte |
| Presentazioni | sì | 21 | 21/11 | Su ordine del Direttore |
| Distribuzione | **no** | 17 saltate | 18/12 | Impostazioni: 5 nuovi al giorno, pilota |
| Costruttore My Maps | sì | 3 | 27/10 | |
| Arricchimento enti | sì | 2 | 25/10 | |
| Qualità mappe | sì | 1 | 2/11 | |
| Eventi, Novità | sì | 1 l'uno | 24/10 | |
| Finanza, Lingue e voce, Ricercatore | sì | 0 | mai | Accesi, ma il loro job non è nell'elenco |
| Commerciale, Social, Pulizia database, Demo, Osservatorio modelli | no | 0 | mai | |

### 3.3 Ordini al Direttore

141 ordini (124 Telegram, 17 pagina): 82 a ottobre, 58 a novembre, 1 a dicembre.

| Esito | Ordini |
|---|---|
| Riusciti | 81 |
| Falliti | 36 |
| In attesa di risposta del titolare | 18 |
| Bloccati | 4 |
| Annullati | 2 |

Per tipo: presentazioni 53, bozze email con la presentazione 25, non capiti 24, enti aggiunti 10, cose da fare 10, ricerca partner 9, altro 10.

Perché falliscono (dai messaggi salvati):
- **L'ente non si trova nel catalogo** con il nome scritto («Bibione», un consorzio, un sito).
- **Più contatti con lo stesso nome**: il Direttore chiede quale e l'ordine resta fallito.
- **Risposta del modello incompleta** (3 casi).
- **Timeout del database** su due presentazioni.
- **Agente Agenzia non installato**: un lavoro per un cliente non turistico non ha chi lo prenda.

**47 uscite aspettano una decisione**: 30 proposte del Direttore, 14 resoconti delle Presentazioni, 3 report.

### 3.4 Tourism Intelligence

| Dato | Quantità |
|---|---|
| Enti attivi | 25.478 (5.920 italiani) |
| Con un sito | 20.915 |
| Con un'email | 3.556 |
| **Verificati** | **32** |
| Destinazioni con dati propri (`tourism_destinations`) | 0 |
| Porti | 988 |
| Aeroporti | 926 |
| Classifica Distribuzione | 146 in fascia A, 1.166 in fascia B, 28 qualificati |
| Profili dei partner (`partner_profiles`) | **0: mai calcolati** |
| Espositori di fiera | 14.376 (ITB 2026 5.597, FITUR 2027 3.400, TTG 2026 2.266, ITB 2027 1.516, BIT 2026 1.037, BMT 2026 431, BIT 2027 129) |

Per tipo: agenzie 3.288, DMC 2.902, tour operator 2.478, strutture ricettive 3.386, fornitori 3.353, compagnie aeree 1.375, enti del turismo (DMO) 891, uffici locali 545, comuni 243, crociere 208.

### 3.5 CRM

| Dato | Quantità |
|---|---|
| Contatti in pipeline | 1.974 |
| Contatti in attesa (holding) | 60.265 |
| Trattative aperte | 1.049 vendite, 7 distribuzione, 5 tourism |
| Bozze email automatiche in attesa | 264 |
| Bozze dell'Ufficio | 5 in attesa, 4 inviate |
| Presentazioni | 10 approvate, 2 pronte |
| Campagne del motore generico | 5, tutte in pausa (2 approvate, 3 in analisi) |
| Wine Project | Sequenza spenta, invio reale spento, demo generica |
| Gmail | Una casella collegata, ultima sincronizzazione 16/11 |

### 3.6 Mappe

| Dato | Quantità |
|---|---|
| Guide online su guides.speaqi.com | 10 (Napoli, Roma, Firenze, Venezia, Milano, Bologna, Lisbona, Capri, Pompei, Costiera Amalfitana) |
| Città in StudioMap | 45: 13 su Speaqi, 5 pronte, 27 in lavorazione |
| Luoghi in StudioMap | 14.167 |

### 3.7 Database

**Aggiornato il 20/12/2026**: le tre migration che mancavano sono applicate in produzione (verificati tabelle, vincolo, colonna e RLS dopo l'applicazione).

| Migration | Applicata | Cosa sblocca |
|---|---|---|
| `20261107100000_marketing_ideas.sql` | 20/12/2026 | Lo stato delle idee di marketing si salva |
| `20261214100000_distribution_packages.sql` | 20/12/2026 | La proposta «pacchetti di guide» dell'Agente Distribuzione |
| `20261214110000_distribution_templates.sql` | 20/12/2026 | Testi delle email ai partner modificabili dalla pagina, numeri per versione |

Lo strumento con cui sono state applicate le registra in `supabase_migrations.schema_migrations` con la data di applicazione (`20261220053005`, `20261220053016`, `20261220053032`), non con il numero del file. Per controllare se una migration c'è, si cerca l'oggetto che crea, non il numero.

Da applicare con il rilascio della newsletter regalo: `20261220120000_gift_campaign.sql` (elenco, risposte, email lette dai siti). Su Speaqi: `AddPrepaidBatchAccessUntil` (parte da sola al deploy dell'API).

Le altre migration di dicembre (demo Wine, mappa mentale, area Two Buttons) sono applicate. Le migration di ottobre e novembre non sono state ricontrollate una per una.

---

### 3.8 Newsletter regalo di Natale (20/12/2026)

Prima campagna verso tutti gli attori italiani di Tourism Intelligence: link personale alle guide fino al 10/01/2027, invio da Acumbamail, risposte lette dall'agente «Risposte newsletter» con ok su Telegram, chi vuole parlare va nel CRM da chiamare. Codice scritto il 20/12/2026 (CRM e Speaqi), da rilasciare. Al 20/12: 2.272 indirizzi validi (994 Tourism Intelligence, 1.278 espositori delle fiere). Dettagli in `CLAUDE.md`, «Newsletter regalo di Natale».

## 4. Cosa serve a Speaqi, area per area

### 4.1 Mappe

**Cosa c'è**: StudioMap costruisce una città (My Maps, patrimonio da Wikidata e OpenStreetMap, scrematura Jev, testi, otto temi, presentazione, itinerari standard, luoghi simbolo con grafiche, trasporti). Speaqi la vende (paywall, dispositivi, pass, partner, traduzioni e voce). L'Ufficio ha la sala di controllo «Città» con quattro comandi (scrivi testi, scrivi guida, pubblica, metti online) e tre agenti: Costruttore My Maps, Qualità mappe, Lingue e voce.

**Cosa è manuale oggi**: tutto. Ogni città parte da un clic in StudioMap o da un ordine al Direttore.

**Cosa si può automatizzare subito** (gli agenti esistono, mancano i job):
- **Qualità mappe** ogni notte: rapporti e richieste di verifica, nessuna correzione applicata.
- **Lingue e voce** ogni notte sulla coda: ha un budget (15 € al giorno) ed è l'unico agente che spende sul serio.
- **Piano del lunedì del Direttore**: propone le mappe che un'opportunità aperta chiede.

**Cosa resta una decisione del titolare**: mettere online una guida (`go_live`), il prezzo, lo scaglione dei punti di una città, l'approvazione delle grafiche.

**Cosa manca nel codice**:
- La pubblicazione in blocco su Speaqi.
- Il prezzo vivo per città sul registro budget dell'Ufficio: la spesa dei comandi città è sul credito OpenRouter di StudioMap e a schermo è una stima.
- `tourism_destinations` è vuota: le città non sono collegate alle loro mappe in Tourism Intelligence, quindi «quali enti servono la città X» passa solo dalla sede dell'ente.

### 4.2 Ricerca

**Cosa c'è**: LeadOcean (ricerca a parole, esportazione, import in Tourism Intelligence, email dai siti), Arricchimento enti (legge i siti e propone email e telefono con la frase di prova), lettura dei siti per i profili dei partner, Eventi e bandi, Osservatorio novità, fonti eventi per città.

**Stato**: l'Arricchimento ha girato due volte. Eventi e Novità una volta. Le fonti di Eventi e Novità sono da configurare (`settings.sources`, `settings.feeds`).

**Il collo di bottiglia è l'email d'ufficio**: 3.556 enti su 25.478 ne hanno una. Senza, l'Agente Distribuzione non può scrivere. La strada è già nel codice: l'agente legge fino a 60 siti per giro (`settings.site_reads`) e l'Arricchimento 15 aziende per corsa. A regime sono circa 1.500 siti al mese.

### 4.3 Tourism Intelligence

**Cosa c'è**: catalogo di enti, porti, aeroporti, fiere, classifica di distribuzione, profili dei partner, presentazioni per destinazione e per partner, filtro per destinazione, scheda snella «crea il contatto → crea la presentazione».

**Dove è debole**:
- **Verifica**: 32 enti verificati. Va bene così: la verifica avviene al primo invio (`tourism_activate`), non serve farla prima.
- **Profili mai calcolati**: si calcolano da soli alla prima corsa dell'Agente Distribuzione.
- **Destinazioni vuote**: vedi §4.1.
- **Fiere**: 14.376 espositori, ma l'email sulle guide per le fiere diverse dal TTG non è scritta. FITUR è dal 20 al 24 gennaio 2027.

### 4.4 Email e commerciale

Ci sono cinque motori che scrivono email. Vanno accesi uno alla volta, perché condividono la stessa casella Gmail e la stessa reputazione.

| Motore | A chi scrive | Stato | Cosa lo ferma |
|---|---|---|---|
| **Agente Distribuzione** | Tour operator, DMC, agenzie (Tourism Intelligence) | Pronto, spento | Agente spento, due migration, alias `info@` da verificare |
| **Wine Project** | Cantine (lista Acumbamail) | Pronto, spento | Job `wine-project` non in elenco, interruttori in pagina spenti |
| **Presentazioni** | Enti del turismo, un'email per presentazione approvata | Funziona su ordine | Bozza sempre da inviare a mano: è voluto |
| **Motore campagne** (Hospitality, consorzi, GAL, Touring) | Liste Acumbamail | In pausa | 3 campagne ancora «in analisi», interruttore generale |
| **Bozze Email AI** (pipeline vendite) | Contatti CRM | 264 bozze ferme | Nessuno le invia; job `orchestrator`, `replies`, `followups` non in elenco |

---

## 5. Cosa vuol dire «automatico», livello per livello

| Livello | Cosa fa il sistema | Cosa fa il titolare |
|---|---|---|
| 0 — Su comando (oggi) | Esegue un ordine | Scrive ogni ordine, approva tutto |
| 1 — Prepara da solo | Ogni mattina prepara email, piano, rapporti | Approva con un tocco su Telegram |
| 2 — Invia da solo | Invia entro tetti e regole, legge le risposte | Guarda i numeri, risponde a chi è interessato |
| 3 — Si corregge da solo | Cambia testi e liste in base alle risposte | Decide prezzi, accordi, pubblicazioni |

L'obiettivo realistico per gennaio è il **livello 2 sulle email ai partner e sul Wine**, e il **livello 1 su tutto il resto**. Il livello 3 non è nel codice.

**Cosa resta umano per scelta, anche a regime**:
- L'invio di una fattura allo SDI.
- Mettere online una guida e deciderne il prezzo.
- Chiudere un accordo con un partner.
- Unire contatti doppi (l'agente propone, il clic unisce).
- La telefonata a chi risponde.

---

## 6. Cosa blocca la partenza delle email

Sei cose, in ordine. Le prime quattro sono verificate; le ultime due vanno controllate perché da fuori non si vedono.

| # | Blocco | Dove si sistema | Verificato |
|---|---|---|---|
| 1 | ~~Due migration della Distribuzione non applicate~~ **Fatto il 20/12/2026** | Supabase | Sì |
| 2 | Agente Distribuzione spento | Ufficio → Squadra → Distribuzione | Sì |
| 3 | Job mancanti nell'elenco del pianificatore (`replies`, `followups`, `wine-project`, `notifications-digest`, `office-director`) | Railway, `AUTOMATION_SCHEDULER_JOBS` | Sì |
| 4 | Gmail non sincronizzata dal 16/11: il collegamento può essere scaduto | Impostazioni → Gmail, ricollegare | Sì (la data) |
| 5 | `info@speaqi.com` dev'essere un alias «Invia come» verificato della casella collegata | Gmail → Impostazioni → Account | No |
| 6 | `DISTRIBUTION_SEND_ENABLED` dev'essere `true` | Railway | No (valore non leggibile) |

Due cose da fare prima di alzare i volumi, non per partire:
- **Autenticazione della posta** (SPF, DKIM, DMARC) sul dominio speaqi.com per gli invii da Gmail. Senza, a 20 email fredde al giorno si finisce nello spam.
- **Le 264 bozze automatiche in attesa** sono vecchie: vanno chiuse o rigenerate prima di accendere `orchestrator`, altrimenti il primo giro ne aggiunge altre sopra.

---

## 7. Piano e date

Il 19 dicembre è sabato. Scrivere a tour operator e agenzie fra il 22 dicembre e il 6 gennaio vuol dire arrivare in caselle chiuse per le feste: le prime tre email della sequenza cadrebbero tutte in quei giorni. Per questo i prerequisiti si fanno subito e le email partono dopo l'Epifania.

### Fase 0 — Prerequisiti (21-23 dicembre)

1. ~~Applicare le tre migration del §3.7.~~ Fatto il 20/12/2026.
2. Ricollegare Gmail e verificare l'alias `info@speaqi.com`.
3. Railway: `AUTOMATION_SCHEDULER_JOBS` = `backup,office-maintenance,db-maintenance,replies,followups,notifications-digest,reconcile-sends,invoices-sdi,office-director,office-distribution,distribution-outreach`. `DISTRIBUTION_SEND_ENABLED` resta com'è. `DISTRIBUTION_DAILY_SEND_CAP` = `20` (se manca vale già 20, ma va scritto: un valore più alto lascerebbe il pilota oltre il suo tetto).
4. Decidere le 47 uscite in attesa (anche rifiutandole in blocco): partire con la coda vuota.
5. Chiudere le 264 bozze vecchie.
6. Controllare SPF, DKIM e DMARC di speaqi.com.

**Prova**: la mattina dopo, in `automation_job_runs` ci sono i job nuovi e su Telegram arriva il piano del Direttore.

### Fase 1 — Simulazione (dal 29 dicembre al 5 gennaio)

Nessuna email parte. Si accende l'Agente Distribuzione con `DISTRIBUTION_SEND_ENABLED` spento: calcola i profili, legge i siti, prepara le email del giorno. Dalla pagina Marketing → Email ai partner si rileggono i testi e la simulazione del giro.

**Si passa alla fase 2 se**: i profili sono calcolati, almeno 100 aziende sono «da scrivere», tre giri di simulazione consecutivi non mostrano un destinatario sbagliato.

### Fase 2 — Pilota con approvazione (da giovedì 7 gennaio)

`DISTRIBUTION_SEND_ENABLED=true`, 5 primi contatti al giorno, ogni email approvata su Telegram. Tetto 20 invii al giorno fra primi contatti e promemoria.

**Si passa alla fase 3 se**, dopo 7 giorni lavorativi: nessun testo corretto a mano negli ultimi 3 giorni, non recapitate sotto il 5%, nessuna disiscrizione anomala, le risposte vengono lette e classificate bene.

**Ci si ferma se**: non recapitate oltre il 10%, una segnalazione di spam, o Gmail limita la casella.

### Fase 3 — Invio da solo (da lunedì 18 gennaio)

Impostazioni dell'agente: `autopilot: true`, `daily_new: 10`. Dal 1° febbraio `daily_new: 20` e, se i numeri tengono, `DISTRIBUTION_DAILY_SEND_CAP` = `40` su Railway: senza cambiare la variabile il tetto resta 20. A 20 al giorno sono circa 420 aziende nuove al mese.

In parallelo si accende **Wine** (job `wine-project`, poi «Sequenza attiva», poi «Invio email reali»), con lo stesso schema: una settimana di controllo, poi da solo. Vinitaly è ad aprile: le cantine vanno contattate entro febbraio.

### Fase 4 — Ufficio che prepara da solo (dal 25 gennaio)

Si aggiungono i job degli agenti che non inviano niente: `office-finance`, `office-entity-enricher`, `office-maps-quality`, `office-events-scout`, `office-news-watch`, `office-presentations`. Poi `office-sales-followup` con l'agente Commerciale acceso, dopo aver spento il vecchio `orchestrator`: i due non devono scrivere agli stessi contatti.

`office-languages-voice` per ultimo e con una coda corta: è l'unico che spende decine di euro.

### Fase 5 — Mappe (febbraio)

Piano del lunedì del Direttore sulle mappe chieste da un'opportunità, Qualità mappe ogni notte, Lingue e voce sulle città pubblicate. La produzione di una città nuova resta un clic del titolare nella sala di controllo.

---

## 8. Cosa va scritto nel codice per arrivarci

In ordine di utilità per l'automazione:

1. **Il Direttore non deve fallire su un nome.** 36 ordini falliti su 141, quasi tutti perché l'ente non si trova o è ambiguo. Serve la ricerca per somiglianza e la scelta con un pulsante su Telegram, come già per le domande.
2. **Un avviso quando un job atteso non parte.** Oggi nessuno si accorge che Finanza o il piano del mattino non girano: l'avviso c'è solo per l'Agente Distribuzione.
3. **Un riquadro unico «cosa gira»** nell'Ufficio: per ogni job, ultima corsa, esito, prossimo orario. Lo storico esiste in `automation_job_runs`, manca la vista.
4. **La classificazione delle risposte con un modello.** Oggi è a regole: va bene per il pilota, non per 400 aziende al mese.
5. **Il preventivo del pacchetto pagato che crea da solo i codici prepagati su Speaqi.** Oggi è «Segna pagato» a mano.
6. **L'email sulle guide per le fiere diverse dal TTG**, prima di FITUR.
7. **Collegare le destinazioni alle mappe** (`tourism_destinations`), così la Distribuzione sceglie i partner per città e non solo per sede.
8. **L'agente Agenzia** per i lavori non turistici, oppure togliere quel ramo dal Direttore.

---

## 9. Rischi

| Rischio | Effetto | Cosa lo contiene |
|---|---|---|
| Reputazione della casella | Le email di tutti i motori finiscono nello spam | Un motore alla volta, tetti bassi, SPF/DKIM/DMARC, fermarsi ai segnali del §7 |
| Due motori sullo stesso contatto | Un'azienda riceve due email diverse nello stesso giorno | Un responsabile per opportunità; `orchestrator` spento quando parte il Commerciale |
| Database sul piano gratuito | Timeout e 504 a intermittenza, già visti su due presentazioni | Passare a un piano a pagamento prima della fase 3 |
| Spesa dei modelli | Lingue e voce può spendere 15 € al giorno | Budget per agente già in vigore; accenderlo per ultimo |
| Nessuno legge le risposte | Un interessato aspetta giorni | Job `replies` acceso dalla fase 0, avviso «Da chiamare» su Telegram |
| Uscite che si accumulano | 47 oggi; a regime l'approvazione diventa il collo di bottiglia | Coda vuota prima di partire; invio da solo dove le regole bastano |

---

## 10. Come si aggiorna questo documento

- Un agente acceso o spento, un job aggiunto, una migration applicata: si corregge il §3 e si cambia la data in testa.
- Una fase del §7 completata: si segna con la data vera.
- I numeri del §3 si rileggono dal database a ogni cambio di fase, non a memoria.
