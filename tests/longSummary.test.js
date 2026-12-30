import test from 'node:test';
import assert from 'node:assert/strict';
import { splitText } from '../services/chunking.js';
import { AIService, MAX_INPUT_CHARS } from '../services/aiService.js';

function mockModel({ onPrompt } = {}) {
    const log = { prompts: [], finals: [], destroyed: 0, created: 0 };
    globalThis.LanguageModel = { create: async () => {
        log.created++;
        return {
            destroy() { log.destroyed++; },
            async prompt(text) { log.prompts.push(text); return onPrompt ? onPrompt(text) : `notes ${log.prompts.length}`; },
            async promptStreaming(text) { log.finals.push(text); return (async function* () { yield 'final'; })(); }
        };
    } };
    return log;
}
const longText = 'This is a sentence about the page. '.repeat(1500) + 'UNIQUE-ENDING.';

test('splitText keeps all content, respects the limit and prefers sentence ends', () => {
    const chunks = splitText(longText, 5000);
    assert.ok(chunks.length > 1);
    assert.ok(chunks.every(c => c.length <= 5000));
    assert.equal(chunks.join(''), longText);
    assert.ok(chunks[0].trimEnd().endsWith('.'));
    assert.deepEqual(splitText('x'.repeat(25), 10).map(c => c.length), [10, 10, 5]);
    assert.deepEqual(splitText('short', 10), ['short']);
});

test('long pages are summarized by parts before the final streamed summary', async () => {
    const log = mockModel();
    const progress = [];
    try {
        await new AIService().summarize('Title', longText, 'normal', 'Focus on dates', (i, n) => progress.push([i, n]));
        assert.ok(log.prompts.length > 1);
        assert.ok(log.prompts.at(-1).includes('UNIQUE-ENDING'), 'end of page is covered');
        assert.ok(log.prompts.every(p => p.includes('Focus on dates')));
        assert.equal(log.finals.length, 1);
        assert.ok(log.finals[0].includes('notes 1') && !log.finals[0].includes('UNIQUE-ENDING'));
        assert.equal(log.destroyed, log.prompts.length, 'part sessions are released');
        assert.deepEqual(progress.at(-1), [log.prompts.length, log.prompts.length]);
    } finally { delete globalThis.LanguageModel; }
});

test('a part that exceeds the model quota is split again', async () => {
    const log = mockModel({ onPrompt: text => {
        if (text.length > 7000) throw Object.assign(new Error('too big'), { name: 'QuotaExceededError' });
        return 'ok';
    } });
    try {
        await new AIService().summarize('Title', longText);
        assert.ok(log.finals.length === 1);
    } finally { delete globalThis.LanguageModel; }
});

test('notes that never shrink still end within the input budget', async () => {
    const log = mockModel({ onPrompt: text => text });
    try {
        await new AIService().summarize('Title', longText);
        assert.ok(log.finals[0].length <= MAX_INPUT_CHARS + 500);
    } finally { delete globalThis.LanguageModel; }
});

test('cancelling during the parts rejects with AbortError and produces no summary', async () => {
    const service = new AIService();
    const log = mockModel({ onPrompt: () => { service.abort(); return 'x'; } });
    try {
        await assert.rejects(service.summarize('Title', longText), { name: 'AbortError' });
        assert.equal(log.prompts.length, 1);
        assert.equal(log.finals.length, 0);
    } finally { delete globalThis.LanguageModel; }
});
