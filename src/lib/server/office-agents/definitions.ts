import type { OfficeAgent } from '@/lib/office'

export type OfficeAgentDefinition = Omit<OfficeAgent, 'user_id'>
/** I budget e gli interruttori salvati dal titolare non si riscrivono. */
export const OFFICE_AGENT_DEFINITIONS: Readonly<Record<string, OfficeAgentDefinition>> = Object.freeze({
  demo_builder:{id:'demo_builder',name:'Demo e temi',department:'mappe',description:'Prepara demo di dieci luoghi e coordina i sette temi, senza pubblicare.',enabled:false,schedule_job:null,model:'gpt-5-mini',daily_budget_cents:900,weekly_budget_cents:2700,monthly_budget_cents:9000,settings:{}},
  office_researcher:{id:'office_researcher',name:'Ricercatore',department:'ricerca',description:'Su incarico del Direttore cerca informazioni pubbliche mancanti, legge le fonti e restituisce solo dati verificabili.',enabled:false,schedule_job:null,model:'gpt-5-mini',daily_budget_cents:100,weekly_budget_cents:350,monthly_budget_cents:1500,settings:{}},
  events_scout:{id:'events_scout',name:'Ricercatore eventi e fiere',department:'ricerca',description:'Eventi e bandi da fonti configurate, attività To Do soltanto dopo approvazione.',enabled:false,schedule_job:'office-events-scout',model:'gpt-5-mini',daily_budget_cents:100,weekly_budget_cents:350,monthly_budget_cents:1500,settings:{sources:[],queries:[]}},
  entity_enricher:{id:'entity_enricher',name:'Arricchimento enti',department:'ricerca',description:'Trova l’ente delle città prioritarie e legge i siti di agenzie, DMC, tour operator, property manager e catene: propone recapiti d’ufficio con le frasi del sito; CRM solo dopo il clic.',enabled:false,schedule_job:'office-entity-enricher',model:'gpt-5-mini',daily_budget_cents:200,weekly_budget_cents:1000,monthly_budget_cents:4000,settings:{}},
  presentations:{id:'presentations',name:'Presentazioni',department:'commerciale',description:'Presentazioni Tourism da approvare e bozze email soltanto dopo il clic del titolare.',enabled:false,schedule_job:'office-presentations',model:'gpt-5-mini',daily_budget_cents:300,weekly_budget_cents:300,monthly_budget_cents:1500,settings:{queue:[]}},
  social:{id:'social',name:'Social',department:'marketing',description:'Bozze Instagram, LinkedIn e Facebook con dati e foto verificati, nessuna pubblicazione.',enabled:false,schedule_job:'office-social',model:'gpt-5-mini',daily_budget_cents:100,weekly_budget_cents:100,monthly_budget_cents:500,settings:{}},
  model_watch:{id:'model_watch',name:'Osservatorio modelli AI',department:'ricerca',description:'Ogni mattina confronta i nuovi modelli OpenRouter con quelli dell’ufficio e invia un report Telegram.',enabled:false,schedule_job:'office-model-watch',model:'gpt-5-mini',daily_budget_cents:2147483647,weekly_budget_cents:2147483647,monthly_budget_cents:2147483647,settings:{}},
  news_watch:{id:'news_watch',name:'Osservatorio novità',department:'ricerca',description:'Rassegna con fonti delle ultime 48 ore, Telegram solo dopo clic.',enabled:false,schedule_job:'office-news-watch',model:'gpt-5-mini',daily_budget_cents:30,weekly_budget_cents:210,monthly_budget_cents:930,settings:{feeds:[],competitors:['STQRY','Cuseum','SmartGuide','VoiceMap','Locatify'],telegram:false}},
  languages_voice:{id:'languages_voice',name:'Lingue e voce',department:'mappe',description:'Completa testi e audio delle mappe in coda entro il budget; le vecchie solo su approvazione.',enabled:false,schedule_job:'office-languages-voice',model:'gpt-5-mini',daily_budget_cents:1500,weekly_budget_cents:6000,monthly_budget_cents:20000,settings:{queue:[]}},
  db_cleaner:{id:'db_cleaner',name:'Pulizia database',department:'operazioni',description:'Trova doppioni e dati sporchi; unisce solo dopo l’approvazione, senza cancellare.',enabled:false,schedule_job:'office-db-cleaner',model:'gpt-5-mini',daily_budget_cents:10,weekly_budget_cents:50,monthly_budget_cents:200,settings:{}},
  maps_quality:{id:'maps_quality',name:'Controllo qualità mappe',department:'mappe',description:'Controlli gratuiti e campione di 20 testi, solo rapporti e proposte da decidere.',enabled:false,schedule_job:'office-maps-quality',model:'gpt-5-mini',daily_budget_cents:200,weekly_budget_cents:1400,monthly_budget_cents:6200,settings:{queue:[]}},
  mymaps_builder:{id:'mymaps_builder',name:'Costruttore My Maps',department:'mappe',description:'Importa fino a 150 candidati da My Maps pubbliche, senza generare testi o pubblicare.',enabled:false,schedule_job:'office-mymaps',model:'gpt-5-mini',daily_budget_cents:300,weekly_budget_cents:1200,monthly_budget_cents:4800,settings:{queue:[],run_budget_cents:300}},
  director: {id:'director',name:'Direttore',department:'direzione',description:'Ogni mattina il piano sulle opportunità: da lavorare, da sbloccare, partner da attivare. Mappe solo se servono.',enabled:false,schedule_job:'office-director',model:'gpt-5-mini',daily_budget_cents:100,weekly_budget_cents:100,monthly_budget_cents:500,settings:{}},
  distribution:{id:'distribution',name:'Distribuzione',department:'commerciale',description:'Ogni mattina feriale sceglie fino a 20 aziende italiane (tour operator, DMC, agenzie) e manda da info@ tre email: pacchetti di guide a prezzo da operatore. Chi risponde finisce nel To Do da chiamare.',enabled:false,schedule_job:'office-distribution',model:'gpt-5-mini',daily_budget_cents:50,weekly_budget_cents:250,monthly_budget_cents:1000,settings:{daily_new:20,autopilot:true,packages:true,foreign:false}},
  gift_replies:{id:'gift_replies',name:'Risposte newsletter',department:'commerciale',description:'Ogni 15 minuti legge le risposte alla newsletter regalo, scrive la replica e la manda su Telegram da approvare. Chi vuole parlare diventa un contatto da chiamare.',enabled:false,schedule_job:'gift-replies',model:'gpt-5-mini',daily_budget_cents:150,weekly_budget_cents:600,monthly_budget_cents:1500,settings:{campaign:'natale-2026',autopilot:false}},
  sales_followup: { id:'sales_followup',name:'Commerciale',department:'commerciale',description:'Bozze di follow-up con fonti CRM, al massimo 15 al giorno.',enabled:false,schedule_job:'office-sales-followup',model:'gpt-5-mini',daily_budget_cents:100,weekly_budget_cents:700,monthly_budget_cents:3100,settings:{} },
  finance: { id: 'finance', name: 'Finanza', department: 'finanza', description: 'Bozze fattura, solleciti da rivedere e chiusura del mese.',
    enabled: false, schedule_job: 'office-finance', model: 'gpt-5-mini',
    daily_budget_cents: 20, weekly_budget_cents: 140, monthly_budget_cents: 620, settings: {} },
})

/** Il registro a slug univoco della base comune appartiene al workspace
 * configurato per le automazioni. Nessun altro utente puo' appropriarsi degli id.
 */
// Il registro si controlla una volta per processo: prima erano due query per agente
// a ogni aggiornamento della pagina (ogni 5-30 secondi).
const ensured = new Set<string>()
export function forgetEnsuredOfficeAgents() { ensured.clear() }

export async function ensureOfficeAgents(admin: any, userId: string) {
  if (!process.env.AUTOMATION_WORKSPACE_USER_ID || userId !== process.env.AUTOMATION_WORKSPACE_USER_ID) return
  if (ensured.has(userId)) return
  const definitions = Object.values(OFFICE_AGENT_DEFINITIONS)
  const { error } = await admin.from('office_agents')
    .upsert(definitions.map((definition) => ({ ...definition, user_id: userId })), { onConflict: 'id', ignoreDuplicates: true })
  if (error) throw error
  const result = await admin.from('office_agents').select('id').eq('user_id', userId).in('id', definitions.map((definition) => definition.id))
  if (result.error) throw result.error
  const owned = new Set((result.data || []).map((row: { id: string }) => row.id))
  const foreign = definitions.find((definition) => !owned.has(definition.id))
  if (foreign) throw new Error(`L’agente ${foreign.id} appartiene a un altro workspace: verifica il registro`)
  ensured.add(userId)
}

async function ensureDefinition(admin: any, userId: string, definition: OfficeAgentDefinition) {
  const { error } = await admin.from('office_agents').upsert({ ...definition, user_id: userId }, { onConflict: 'id', ignoreDuplicates: true })
  if (error) throw error
  const result = await admin.from('office_agents').select('id').eq('id', definition.id).eq('user_id', userId).maybeSingle()
  if (result.error) throw result.error
  if (!result.data) throw new Error(`L’agente ${definition.id} appartiene a un altro workspace: verifica il registro`)
}

/** Anche un vecchio ordine ripreso dal worker deve trovare il nuovo agente. */
export async function ensureOfficeResearcher(admin: any, userId: string) {
  if (!process.env.AUTOMATION_WORKSPACE_USER_ID || userId !== process.env.AUTOMATION_WORKSPACE_USER_ID) return
  if (ensured.has(userId)) return
  await ensureDefinition(admin, userId, OFFICE_AGENT_DEFINITIONS.office_researcher)
}
