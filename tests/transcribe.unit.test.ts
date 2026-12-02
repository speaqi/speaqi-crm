import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { transcribeAudio, transcriptionModel, TranscriptionError } from '../src/lib/server/transcribe'

describe('trascrizione dei vocali su OpenRouter', () => {
  const env = { ...process.env }
  const realFetch = globalThis.fetch
  let calls: Array<{ url: string; init: RequestInit }> = []

  beforeEach(() => {
    calls = []
    process.env.OPENROUTER_API_KEY = 'or-test'
    delete process.env.TRANSCRIPTION_MODEL
    delete process.env.OPENAI_TRANSCRIBE_MODEL
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), init })
      return new Response(JSON.stringify({ text: ' Domani chiamo Bianchi. ', usage: { seconds: 4, cost: 0.0004 } }), { status: 200 })
    }) as typeof fetch
  })
  afterEach(() => {
    process.env = { ...env }
    globalThis.fetch = realFetch
  })

  it('manda il vocale a OpenRouter con il modello Microsoft e la chiave OpenRouter', async () => {
    const text = await transcribeAudio(new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/ogg' }), { fileName: 'voce.ogg' })
    assert.equal(text, 'Domani chiamo Bianchi.')
    assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/audio/transcriptions')
    assert.equal((calls[0].init.headers as Record<string, string>).Authorization, 'Bearer or-test')
    const form = calls[0].init.body as FormData
    assert.equal(form.get('model'), 'microsoft/azure-llm-speech')
    assert.equal(form.get('language'), 'it')
  })

  it('un nome di modello OpenAI vecchio diventa quello di OpenRouter', () => {
    process.env.OPENAI_TRANSCRIBE_MODEL = 'gpt-4o-mini-transcribe'
    assert.equal(transcriptionModel(), 'openai/gpt-4o-mini-transcribe')
    process.env.TRANSCRIPTION_MODEL = 'elevenlabs/scribe-v2'
    assert.equal(transcriptionModel(), 'elevenlabs/scribe-v2')
  })

  it('senza chiave OpenRouter non chiama nessuno, anche con la chiave OpenAI', async () => {
    delete process.env.OPENROUTER_API_KEY
    process.env.OPENAI_API_KEY = 'openai-key'
    await assert.rejects(transcribeAudio(new Blob([new Uint8Array([1])])), (error: unknown) => error instanceof TranscriptionError && error.status === 500)
    assert.equal(calls.length, 0)
  })

  it('un errore di OpenRouter diventa un 502 leggibile', async () => {
    globalThis.fetch = (async () => new Response('{"error":{"message":"Insufficient credits"}}', { status: 402 })) as typeof fetch
    await assert.rejects(transcribeAudio(new Blob([new Uint8Array([1])])), (error: unknown) => error instanceof TranscriptionError && error.status === 502)
  })
})
