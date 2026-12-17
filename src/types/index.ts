export type ContactScope = 'crm' | 'holding' | 'personal'
export type MarketingStatus =
  | 'not_ready'
  | 'ready_to_draft'
  | 'draft_created'
  | 'ready_to_send'
  | 'sent'
  | 'followup_due'
  | 'paused'
  | 'unsubscribed'

export interface PipelineStage {
  id: string
  user_id?: string
  name: string
  order: number
  color?: string | null
  system_key?: string | null
  created_at?: string
}

export interface CRMContact {
  id: string
  user_id?: string
  name: string
  email?: string | null
  phone?: string | null
  category?: string | null
  company?: string | null
  billing_tax_id?: string | null
  billing_pec?: string | null
  billing_sdi?: string | null
  billing_address?: string | null
  billing_zip?: string | null
  billing_city?: string | null
  event_tag?: string | null
  list_name?: string | null
  country?: string | null
  language?: string | null
  status: string
  source?: string | null
  priority: number
  score?: number | null
  assigned_agent?: string | null
  responsible?: string | null
  value?: number | null
  note?: string | null
  email_draft_note?: string | null
  legacy_id?: string | null
  contact_scope?: ContactScope | null
  personal_section?: string | null
  promoted_at?: string | null
  win_probability?: number | null
  lost_reason?: string | null
  company_size?: string | null
  industry?: string | null
  last_activity_summary?: string | null
  last_contact_at?: string | null
  /** Quante volte il contatto è stato lavorato (chiamate/note/email registrate). Segnale di pertinenza. */
  engagement_count?: number | null
  next_followup_at?: string | null
  next_action_at?: string | null
  email_open_count?: number | null
  email_click_count?: number | null
  last_email_open_at?: string | null
  last_email_click_at?: string | null
  email_unsubscribed_at?: string | null
  email_unsubscribe_source?: string | null
  marketing_status?: MarketingStatus | null
  marketing_paused_until?: string | null
  is_partner?: boolean | null
  hidden?: boolean | null
  stage_entered_at?: string | null
  first_closed_at?: string | null
  won_at?: string | null
  created_at: string
  updated_at: string
}

export interface Activity {
  id: string
  contact_id: string
  user_id?: string
  type: string
  content?: string | null
  metadata?: Record<string, unknown> | null
  created_at: string
}

export interface ActivityContactSnapshot {
  id: string
  name: string
  email?: string | null
  status?: string | null
  priority?: number | null
  contact_scope?: ContactScope | null
  personal_section?: string | null
  responsible?: string | null
}

export interface ActivityWithContact extends Activity {
  contact?: ActivityContactSnapshot | null
}

export type TodoArea = 'speaqi' | 'twobuttons' | 'personale' | 'altro'

export type TodoProgressState = 'todo' | 'in_progress' | 'blocked' | 'done'

export interface Task {
  id: string
  contact_id?: string | null
  user_id?: string
  type: string
  title?: string | null
  action?: 'send_email' | 'call' | 'wait' | null
  due_date?: string | null
  priority?: 'low' | 'medium' | 'high' | null
  status: 'pending' | 'done'
  note?: string | null
  idempotency_key?: string | null
  started_at?: string | null
  rescheduled_at?: string | null
  reschedule_count?: number
  /** Solo task standalone (/todo): ambito, avanzamento e inizio previsto. */
  area?: TodoArea | null
  progress_state?: TodoProgressState | null
  progress_percent?: number | null
  start_date?: string | null
  /** Colonna personalizzata della lavagna (raggruppamento "Le mie colonne"); null = Da smistare. */
  board_column_id?: string | null
  calendar_event_id?: string | null
  calendar_event_link?: string | null
  calendar_synced_at?: string | null
  completed_at?: string | null
  created_at: string
  updated_at: string
}

export interface TaskWithContact extends Task {
  contact?: {
    id: string
    name: string
    status: string
    source?: string | null
    category?: string | null
    company?: string | null
    phone?: string | null
    responsible?: string | null
    event_tag?: string | null
    last_activity_summary?: string | null
    contact_scope?: ContactScope | null
    personal_section?: string | null
    is_partner?: boolean | null
    priority: number
    next_followup_at?: string | null
  } | null
}

export interface Deal {
  id: string
  user_id?: string
  contact_id: string
  title: string
  counterparty?: string | null
  stage: string
  value?: number | null
  quote_id?: string | null
  expected_close_at?: string | null
  outcome?: 'won' | 'lost' | null
  lost_reason?: string | null
  closed_at?: string | null
  created_at: string
  updated_at: string
  /** Percorso unico delle opportunità (src/lib/opportunities.ts). */
  pipeline?: 'vendite' | 'tourism' | 'distribuzione' | 'agency'
  role?: string | null
  owner?: string | null
  next_step?: string | null
  next_step_due?: string | null
  map_ref?: string | null
  entity_id?: string | null
  signed_at?: string | null
  activated_at?: string | null
}

export interface ContactDetail {
  contact: CRMContact
  activities: Activity[]
  tasks: Task[]
  emails: GmailMessage[]
  gmail: GmailAccountStatus
  deals?: Deal[]
}

export interface CRMState {
  stages: PipelineStage[]
  contacts: CRMContact[]
  tasks: TaskWithContact[]
}

export interface TeamMember {
  id: string
  user_id?: string
  auth_user_id?: string | null
  is_current_admin?: boolean
  name: string
  email?: string | null
  color?: string | null
  allowed_areas?: string[] | null
  created_at: string
  updated_at: string
}

export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'paid' | 'cancelled'
export type QuotePaymentMethod = 'bank_transfer' | 'stripe' | 'both'
export type QuotePaymentState = 'pending' | 'deposit_requested' | 'paid' | 'waived'
export type QuotePaymentTermsMode = 'percent' | 'manual'
/** `year` = abbonamento annuale pagato con carta e rinnovato da Stripe. */
export type QuoteBillingInterval = 'one_time' | 'year'

export interface QuoteLineItem {
  id?: string
  description: string
  details?: string | null
  quantity: number
  /** Prezzo effettivo in offerta (netto IVA) */
  unit_price: number
  /** Prezzo di listino / prima dello sconto, solo espositivo (stesso criterio di unit_price) */
  list_unit_price?: number | null
  line_total?: number
  /** Identificativo condiviso dalle alternative tra cui il cliente deve sceglierne una. */
  choice_group_id?: string | null
  /** Etichetta mostrata sopra le alternative (es. "Scegli la durata"). */
  choice_group_label?: string | null
  /** Solo una riga per gruppo concorre al totale del preventivo. */
  selected?: boolean
}

export interface QuoteContactSnapshot {
  id: string
  name: string
  email?: string | null
  company?: string | null
  billing_tax_id?: string | null
  billing_pec?: string | null
  billing_sdi?: string | null
  billing_address?: string | null
  billing_zip?: string | null
  billing_city?: string | null
  phone?: string | null
  status?: string | null
  responsible?: string | null
  assigned_agent?: string | null
}

export interface Quote {
  id: string
  user_id?: string
  contact_id?: string | null
  contact?: QuoteContactSnapshot | null
  quote_number: string
  public_token: string
  status: QuoteStatus
  title: string
  customer_name: string
  customer_email?: string | null
  customer_company?: string | null
  customer_tax_id?: string | null
  customer_pec?: string | null
  customer_sdi?: string | null
  customer_address?: string | null
  customer_zip?: string | null
  customer_city?: string | null
  items: QuoteLineItem[]
  currency: string
  subtotal_amount: number
  discount_amount: number
  tax_rate: number
  tax_amount: number
  total_amount: number
  payment_terms_mode?: QuotePaymentTermsMode
  deposit_percent: number
  deposit_manual_amount?: number | null
  deposit_amount: number
  balance_amount: number
  payment_method: QuotePaymentMethod
  payment_state: QuotePaymentState
  payment_terms_note?: string | null
  bank_transfer_instructions?: string | null
  stripe_checkout_url?: string | null
  stripe_checkout_session_id?: string | null
  stripe_payment_status?: string | null
  contract_auto_accepted: boolean
  contract_terms?: string | null
  contract_accepted_at?: string | null
  contract_signer_email?: string | null
  quote_acceptance_email?: string | null
  quote_acceptance_token?: string | null
  quote_acceptance_sent_at?: string | null
  valid_until?: string | null
  public_note?: string | null
  internal_note?: string | null
  sent_at?: string | null
  accepted_at?: string | null
  paid_at?: string | null
  created_at: string
  updated_at?: string
  deal_id?: string | null
  /** Opportunità Speaqi Agency a cui appartiene il preventivo. */
  agency_project_id?: string | null
  tourism_deck_id?: string | null
  billing_interval?: QuoteBillingInterval
  stripe_customer_id?: string | null
  stripe_subscription_id?: string | null
  /** Stato Stripe dell'abbonamento, cosi' come arriva (active, past_due, canceled…). */
  subscription_status?: string | null
  current_period_end?: string | null
  cancel_at_period_end?: boolean
  /** Membro del team che ha creato il preventivo dal link vendita. */
  sales_team_member_id?: string | null
  contract_signer_name?: string | null
  /** Solo da get_public_quote: la firma esiste, l'immagine resta nel CRM. */
  has_signature?: boolean
  contract_signed_at?: string | null
}

export interface QuoteSignature {
  quote_id: string
  signer_name: string
  signer_email?: string | null
  signature_png: string
  ip?: string | null
  user_agent?: string | null
  channel: 'email' | 'in_person'
  signed_at: string
}

export interface SalesLinkStatus {
  team_member_id: string
  created_at: string
  token_hint?: string | null
  last_used_at?: string | null
}

export type OperatingQueueMode = 'calls' | 'overdue' | 'quotes' | 'all'

export interface OperatingQueueItem {
  contact: CRMContact
  rank_score: number
  rank_reasons: string[]
  recommended_action: 'call' | 'send_email' | 'recover_quote' | 'schedule_followup' | 'review'
  due_at?: string | null
  task?: Task | null
  quote?: Quote | null
  last_activity?: Activity | null
}

export interface QuoteInput {
  contact_id?: string | null
  quote_number?: string
  status?: QuoteStatus
  title: string
  customer_name: string
  customer_email?: string | null
  customer_company?: string | null
  customer_tax_id?: string | null
  customer_pec?: string | null
  customer_sdi?: string | null
  customer_address?: string | null
  customer_zip?: string | null
  customer_city?: string | null
  items: QuoteLineItem[]
  discount_amount?: number | null
  tax_rate?: number | null
  payment_terms_mode?: QuotePaymentTermsMode
  deposit_percent?: number | null
  deposit_manual_amount?: number | null
  payment_method?: QuotePaymentMethod
  payment_terms_note?: string | null
  bank_transfer_instructions?: string | null
  contract_terms?: string | null
  valid_until?: string | null
  public_note?: string | null
  internal_note?: string | null
  billing_interval?: QuoteBillingInterval
}

export interface VoiceNote {
  uid?: string
  _u?: string
  title?: string
  ts?: string
  duration?: number
  dur?: number
  transcript?: string
  created_at?: string
}

export interface ContactInput {
  name: string
  email?: string
  phone?: string
  category?: string
  company?: string
  billing_tax_id?: string
  billing_pec?: string
  billing_sdi?: string
  billing_address?: string
  billing_zip?: string
  billing_city?: string
  event_tag?: string
  list_name?: string
  country?: string
  language?: string
  status: string
  source?: string
  priority: number
  score?: number | null
  assigned_agent?: string
  responsible?: string
  value?: number | null
  note?: string
  email_draft_note?: string
  contact_scope?: ContactScope
  personal_section?: string
  next_followup_at?: string | null
  next_action_at?: string | null
  initial_task_note?: string
  win_probability?: number | null
  lost_reason?: string | null
  company_size?: string | null
  industry?: string | null
  is_partner?: boolean | null
  hidden?: boolean | null
}

export interface ActivityInput {
  type: string
  content: string
  metadata?: Record<string, unknown>
  next_followup_at?: string | null
  task_type?: string
  task_note?: string
  task_priority?: 'low' | 'medium' | 'high'
}

export interface TaskInput {
  type: string
  title?: string | null
  action?: 'send_email' | 'call' | 'wait'
  due_date: string
  priority?: 'low' | 'medium' | 'high'
  note?: string
  idempotency_key?: string
}

export interface StandaloneTaskInput {
  title: string
  note?: string
  due_date?: string | null
  start_date?: string | null
  priority?: 'low' | 'medium' | 'high'
  area?: TodoArea
  progress_state?: TodoProgressState
  progress_percent?: number
  board_column_id?: string | null
}

/** Campi aggiornabili di un task standalone via PATCH /api/tasks/standalone. */
export interface StandaloneTaskPatch {
  title?: string
  note?: string | null
  priority?: 'low' | 'medium' | 'high'
  status?: 'pending' | 'done'
  due_date?: string | null
  start_date?: string | null
  started_at?: string | null
  area?: TodoArea
  progress_state?: TodoProgressState
  progress_percent?: number
  board_column_id?: string | null
  calendar_action?: 'sync' | 'unsync'
}

/**
 * Una colonna della lavagna To Do scritta a mano (tabella `todo_board_columns`).
 * Le schede ci arrivano solo trascinandole: nessun automatismo le sposta.
 */
export interface TodoBoardColumn {
  id: string
  user_id?: string
  label: string
  hint?: string | null
  tone: string
  position: number
  created_at?: string
  updated_at?: string
}

export interface GmailAccountStatus {
  connected: boolean
  email?: string | null
  last_sync_at?: string | null
  signature_readable?: boolean
  needs_reconnect_for_signature?: boolean
  needs_reconnect?: boolean
}

export interface GmailMessage {
  id: string
  user_id?: string
  gmail_account_id: string
  contact_id?: string | null
  gmail_message_id: string
  gmail_thread_id?: string | null
  direction: 'inbound' | 'outbound'
  subject?: string | null
  from_email?: string | null
  to_emails: string[]
  cc_emails: string[]
  snippet?: string | null
  body_text?: string | null
  body_html?: string | null
  sent_at?: string | null
  synced_at: string
  created_at: string
}

export interface SentMessageHistoryItem {
  id: string
  source: string
  subject?: string | null
  recipient: string
  status?: string | null
  sent_at: string
  contact?: {
    id: string
    name: string
  } | null
}

export interface LeadMemory {
  id?: string
  lead_id: string
  summary?: string | null
  last_intent?: string | null
  tone?: string | null
  language_detected?: string | null
  last_updated?: string
  created_at?: string
}

export interface SpecLead {
  id: string
  email?: string | null
  phone?: string | null
  name: string
  category?: string | null
  company?: string | null
  country?: string | null
  language?: string | null
  status: string
  score: number
  source?: string | null
  assigned_agent?: string | null
  last_contact_at?: string | null
  next_action_at?: string | null
  created_at: string
  updated_at: string
}

export interface NextActionSuggestion {
  action: 'send_email' | 'call' | 'wait'
  delay_hours: number
  priority: 'low' | 'medium' | 'high'
  reason?: string | null
}
