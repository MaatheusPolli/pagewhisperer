import test from 'node:test';
import assert from 'node:assert/strict';
import { AIService } from '../services/aiService.js';

test('follow-up questions reuse context; another page starts a new conversation', async () => {
  const sessions = [];
  globalThis.LanguageModel = { create: async () => {
    const session = { destroyed: false, prompts: [], destroy() { this.destroyed = true; },
      async promptStreaming(prompt) { this.prompts.push(prompt); return (async function* () { yield 'answer'; })(); } };
    sessions.push(session);
    return session;
  } };
  try {
    const service = new AIService();
    for await (const part of await service.answerQuestion('page A', 'first?')) assert.equal(part, 'answer');
    for await (const part of await service.answerQuestion('page A', 'follow-up?')) assert.equal(part, 'answer');
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].prompts.length, 2);
    await service.answerQuestion('page B', 'another?');
    assert.equal(sessions.length, 2);
    assert.equal(sessions[0].destroyed, true);
    await service.summarize('Title', 'page B');
    await service.answerQuestion('page B', 'after summary?');
    assert.equal(sessions.length, 4);
    await service.summarize('Title', 'page B', 'normal', 'Focus on dates');
    assert.match(sessions.at(-1).prompts[0], /Focus on dates/);
    await assert.rejects(service.summarize('Title', 'text', 'normal', 'x'.repeat(1001)));
  } finally { delete globalThis.LanguageModel; }
});
