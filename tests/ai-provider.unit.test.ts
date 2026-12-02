import { afterEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { aiApiKey, aiConfigured, aiModel, aiUrl, toOpenRouterModel } from '../src/lib/server/ai-provider'

describe('fornitore unico dei modelli: OpenRouter', () => {
  const env = { ...process.env }
  afterEach(() => { process.env = { ...env } })

  it('usa solo la chiave OpenRouter, mai quella OpenAI', () => {
    delete process.env.OPENROUTER_API_KEY
    process.env.OPENAI_API_KEY = 'openai-key'
    assert.equal(aiApiKey(), undefined)
    assert.equal(aiConfigured(), false)
    process.env.OPENROUTER_API_KEY = ' or-key '
    assert.equal(aiApiKey(), 'or-key')
  })

  it('i nomi dei modelli nelle env restano validi', () => {
    assert.equal(toOpenRouterModel('gpt-5-mini'), 'openai/gpt-5-mini')
    assert.equal(toOpenRouterModel('gpt-5.4-mini-2026-03-17'), 'openai/gpt-5.4-mini')
    assert.equal(toOpenRouterModel('anthropic/claude-sonnet-5.5'), 'anthropic/claude-sonnet-5.5')
    assert.equal(aiModel(undefined, '', 'gpt-4o-mini'), 'openai/gpt-4o-mini')
    assert.equal(aiModel('gpt-5.1', 'gpt-5-mini'), 'openai/gpt-5.1')
  })

  it('stesse API di OpenAI, su OpenRouter', () => {
    assert.equal(aiUrl('responses'), 'https://openrouter.ai/api/v1/responses')
    assert.equal(aiUrl('chat/completions'), 'https://openrouter.ai/api/v1/chat/completions')
  })
})
