// Integração do painel lateral: panel.html + panel.js reais, com Chrome e IA simulados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../sidepanel/panel.html', import.meta.url), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 20));
let instance = 0;

async function openPanel({ store = {}, summarizer } = {}) {
    const dom = new JSDOM(html);
    const log = { summaries: 0, questions: [], pageText: 'Real page text' };
    globalThis.document = dom.window.document;
    globalThis.chrome = {
        tabs: { query: async () => [{ id: 1, url: 'https://example.com/a', title: 'Page A' }] },
        runtime: { sendMessage: async () => ({ title: 'Page A', url: 'https://example.com/a', text: log.pageText }) },
        storage: { local: {
            get: async key => (key in store ? { [key]: structuredClone(store[key]) } : {}),
            set: async values => Object.assign(store, structuredClone(values))
        } }
    };
    globalThis.LanguageModel = {
        availability: async () => 'available',
        create: async () => ({
            destroy() {},
            async promptStreaming(prompt) {
                if (prompt.includes('Question')) log.questions.push(prompt); else log.summaries++;
                const answer = `answer ${log.summaries}`;
                return (async function* () { yield answer; })();
            }
        })
    };
    globalThis.LanguageDetector = undefined;
    globalThis.Translator = { availability: async () => 'available',
        create: async () => ({ translate: async t => `PT:${t}` }) };
    globalThis.Summarizer = summarizer;
    await import(`../sidepanel/panel.js?instance=${++instance}`);
    await tick();
    const $ = id => dom.window.document.getElementById(id);
    const click = async id => { $(id).click(); await tick(); };
    const ask = async question => { $('qa-input').value = question; await click('qa-btn'); };
    return { $, click, ask, log, store };
}

test('cached summary still answers questions from the real page text', async () => {
    const panel = await openPanel({ store: { 'cache_https://example.com/a_normal': 'cached summary' } });
    await panel.click('summarize-btn');
    assert.match(panel.$('summary-output').textContent, /cached summary/);
    await panel.ask('what?');
    assert.match(panel.log.questions[0], /Real page text/);
});

test('changing the summary focus does not return the previous cached summary', async () => {
    const panel = await openPanel();
    await panel.click('summarize-btn');
    await panel.click('reset-btn');
    panel.$('summary-instructions').value = 'dates only';
    await panel.click('summarize-btn');
    assert.equal(panel.log.summaries, 2);
});

test('history keeps five items, shows the latest version and does not answer about another page', async () => {
    const history = [1, 2, 3, 4, 5].map(n => ({ title: `Old ${n}`, summary: `old ${n}`, date: new Date().toISOString(), id: n }));
    const panel = await openPanel({ store: { history } });
    await panel.click('summarize-btn');
    assert.equal(panel.store.history.length, 5);
    assert.equal(panel.store.history[0].title, 'Page A');
    await panel.click('reset-btn');
    panel.$('history-list').children[1].click();
    await panel.ask('what?');
    assert.equal(panel.log.questions.length, 0);
    assert.match(panel.$('qa-output').textContent, /resuma novamente/i);
});

test('translate button toggles between translation and original repeatedly', async () => {
    const panel = await openPanel();
    await panel.click('summarize-btn');
    for (let round = 0; round < 2; round++) {
        await panel.click('translate-toggle');
        assert.match(panel.$('summary-output').textContent, /PT:answer/);
        await panel.click('translate-toggle');
        assert.doesNotMatch(panel.$('summary-output').textContent, /PT:/);
        assert.equal(panel.$('translate-toggle').textContent, 'Traduzir para PT');
    }
});

test('retry button leaves the error screen', async () => {
    const panel = await openPanel();
    panel.log.pageText = '';
    globalThis.chrome.runtime.sendMessage = async () => ({ error: 'boom' });
    await panel.click('summarize-btn');
    assert.ok(!panel.$('error-screen').classList.contains('hidden'));
    await panel.click('retry-btn');
    assert.ok(panel.$('error-screen').classList.contains('hidden'));
    assert.ok(!panel.$('welcome-screen').classList.contains('hidden'));
});

test('native Summarizer is used only when the user opts in', async () => {
    const summarizer = { availability: async () => 'available', create: async () => ({
        destroy() {}, summarizeStreaming: () => (async function* () { yield 'native result'; })() }) };
    const panel = await openPanel({ summarizer });
    await panel.click('summarize-btn');
    assert.equal(panel.log.summaries, 1);
    await panel.click('reset-btn');
    panel.$('native-summarizer').checked = true;
    await panel.click('summarize-btn');
    assert.match(panel.$('summary-output').textContent, /native result/);
    assert.equal(panel.log.summaries, 1);
});
