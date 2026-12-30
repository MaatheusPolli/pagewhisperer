import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { AIService } from '../services/aiService.js';

const html = readFileSync(new URL('../sidepanel/panel.html', import.meta.url), 'utf8');
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
const gate = () => { let open; const wait = new Promise(r => { open = r; }); return { wait, open }; };
const stream = text => (async function* () { yield text; })();
let instance = 0;

test('a question cancelled while its session is being created is not retried and frees the session', async () => {
    const creating = gate();
    let created = 0, destroyed = 0;
    globalThis.LanguageModel = { create: async () => {
        created++;
        await creating.wait;
        return { destroy() { destroyed++; }, promptStreaming: async (_p, { signal }) => { signal.throwIfAborted(); return stream('x'); } };
    } };
    try {
        const service = new AIService();
        const pending = service.answerQuestion('page', 'q?');
        service.abort();
        creating.open();
        await assert.rejects(pending, { name: 'AbortError' });
        assert.equal(created, 1);
        assert.equal(destroyed, 1);
        assert.equal(service.session, null);
    } finally { delete globalThis.LanguageModel; }
});

test('cancelling during the retry wait does not open another session', async () => {
    let created = 0;
    globalThis.LanguageModel = { create: async () => { created++; throw new Error('busy'); } };
    try {
        const service = new AIService();
        const pending = service.summarize('T', 'text');
        await tick();
        service.abort();
        await assert.rejects(pending, { name: 'AbortError' });
        assert.equal(created, 1);
    } finally { delete globalThis.LanguageModel; }
});

async function openPanel({ summarizer, translate, promptStreaming } = {}) {
    const dom = new JSDOM(html);
    const log = { prompts: [], sessions: 0 };
    globalThis.document = dom.window.document;
    globalThis.alert = () => {};
    globalThis.chrome = {
        tabs: { query: async () => [{ id: 1, url: 'https://example.com/a' }] },
        runtime: { sendMessage: async () => ({ title: 'A', text: 'page text' }) },
        storage: { local: { get: async () => ({}), set: async () => {} } }
    };
    globalThis.LanguageModel = { availability: async () => 'available', create: async () => {
        const session = ++log.sessions;
        return { destroy() {}, async promptStreaming(prompt) {
            log.prompts.push(prompt);
            return promptStreaming ? promptStreaming(prompt, session) : stream('answer');
        } };
    } };
    globalThis.LanguageDetector = undefined;
    globalThis.Translator = { availability: async () => 'available',
        create: async () => ({ translate: translate ?? (async t => `PT:${t}`) }) };
    globalThis.Summarizer = summarizer;
    await import(`../sidepanel/panel.js?cancel=${++instance}`);
    await tick();
    const $ = id => dom.window.document.getElementById(id);
    const click = async id => { $(id).click(); await tick(); };
    return { $, click, log };
}

test('cancelling while the native Summarizer is checked does not fall back to the Prompt API', async () => {
    const checking = gate();
    const panel = await openPanel({ summarizer: { availability: async () => { await checking.wait; return 'unavailable'; } } });
    panel.$('native-summarizer').checked = true;
    await panel.click('summarize-btn');
    await panel.click('cancel-btn');
    checking.open();
    await tick();
    assert.equal(panel.log.prompts.length, 0);
});

test('clicking translate again while translating keeps the original summary recoverable', async () => {
    const translating = gate();
    const panel = await openPanel({ translate: async t => { await translating.wait; return `PT:${t}`; } });
    await panel.click('summarize-btn');
    await panel.click('translate-toggle');
    await panel.click('translate-toggle');
    translating.open();
    await tick();
    await panel.click('translate-toggle');
    assert.match(panel.$('summary-output').textContent, /answer/);
    assert.doesNotMatch(panel.$('summary-output').textContent, /Traduzindo|PT:/);
});

test('translate is ignored while the summary is still streaming', async () => {
    const rest = gate();
    const panel = await openPanel({ promptStreaming: () => (async function* () { yield 'first '; await rest.wait; yield 'second'; })() });
    await panel.click('summarize-btn');
    await panel.click('translate-toggle');
    rest.open();
    await tick();
    assert.doesNotMatch(panel.$('summary-output').textContent, /PT:/);
    assert.match(panel.$('summary-output').textContent, /first second/);
});

test('a conversation that fills the context window starts a new session on the next question', async () => {
    const panel = await openPanel({ promptStreaming: (prompt, session) => (async function* () {
        if (prompt.includes('Follow-up')) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
        yield `ok ${session}`;
    })() });
    await panel.click('summarize-btn');
    for (const question of ['one', 'two', 'three']) {
        panel.$('qa-input').value = question;
        await panel.click('qa-btn');
    }
    assert.match(panel.$('qa-output').textContent, /ok 3/);
});
