import test from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { formatMarkdown, calculateTimeSaved } from '../services/formatService.js';
import { AIService } from '../services/aiService.js';
import { TranslationService } from '../services/translationService.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// --- Formatação e XSS ---

test('Security: formatMarkdown escapa HTML para impedir XSS', () => {
    const output = formatMarkdown('<script>alert("xss")</script> **bold**');

    assert.ok(!output.includes('<script>'), 'Não deve conter tag script crua');
    assert.ok(output.includes('&lt;script&gt;'), 'Tag deve estar escapada');
    assert.ok(output.includes('<strong>bold</strong>'), 'Markdown continua formatado');
});

test('Security: formatMarkdown neutraliza atributos e aspas em payloads de XSS', () => {
    const payload = '<img src=x onerror="alert(1)"> \'><svg onload=alert(1)>';
    const dom = new JSDOM('<!DOCTYPE html><div id="out"></div>');
    const out = dom.window.document.getElementById('out');
    out.innerHTML = formatMarkdown(payload);

    assert.strictEqual(out.querySelector('img'), null, 'Não deve criar elemento img');
    assert.strictEqual(out.querySelector('svg'), null, 'Não deve criar elemento svg');
    assert.strictEqual(out.querySelector('[onerror]'), null);
});

test('UX: formatMarkdown trata títulos, listas, negrito e itálico', () => {
    const output = formatMarkdown('# Title\n* Item 1\n**Bold** and *Italic*');

    assert.ok(output.includes('<h1>Title</h1>'));
    assert.ok(output.includes('<li>Item 1</li>'));
    assert.ok(output.includes('<strong>Bold</strong>'));
    assert.ok(output.includes('<em>Italic</em>'));
});

test('Performance: calculateTimeSaved usa 200 palavras por minuto', () => {
    const original = 'word '.repeat(1000);
    const summary = 'word '.repeat(100);
    assert.strictEqual(calculateTimeSaved(original, summary), 5); // (1000 - 100) / 200 = 4.5 -> 5
    assert.strictEqual(calculateTimeSaved('a b', 'a b c'), 1, 'Mínimo de 1 minuto');
});

// --- Extração de conteúdo (content script real, executado com chrome simulado) ---

function loadContentScript(html, url) {
    const dom = new JSDOM(html, { url });
    // jsdom não implementa innerText (existe no Chrome): aproximação com textContent
    Object.defineProperty(dom.window.HTMLElement.prototype, 'innerText', {
        configurable: true,
        get() { return this.textContent; }
    });
    let listener = null;
    const chromeMock = {
        runtime: {
            onMessage: { addListener: (fn) => { listener = fn; } }
        }
    };
    const context = {
        window: dom.window,
        document: dom.window.document,
        chrome: chromeMock
    };
    context.globalThis = context;
    vm.createContext(context);
    vm.runInContext(readFileSync(resolve(root, 'content/content-script.js'), 'utf8'), context);
    return {
        listener,
        request(type) {
            return new Promise((res) => {
                const ret = listener({ type }, {}, res);
                assert.strictEqual(ret, true, 'Listener deve manter o canal aberto');
            });
        }
    };
}

test('Extraction: remove menu, rodapé, scripts e anúncios do texto principal', async () => {
    const page = loadContentScript(`<!DOCTYPE html>
        <html><head><title>Artigo de teste</title></head>
        <body>
            <nav>Menu lateral</nav>
            <div class="ads">Anuncio</div>
            <script>var x = 1;</script>
            <main><h1>Título</h1><p>Conteúdo   principal\n\nda página.</p></main>
            <footer>Rodapé</footer>
        </body></html>`, 'https://exemplo.com/artigo');

    const content = await page.request('GET_PAGE_CONTENT');

    assert.strictEqual(content.title, 'Artigo de teste');
    assert.strictEqual(content.url, 'https://exemplo.com/artigo');
    assert.ok(content.text.includes('Conteúdo principal da página.'), 'Espaços normalizados');
    assert.ok(!content.text.includes('Menu lateral'));
    assert.ok(!content.text.includes('Anuncio'));
    assert.ok(!content.text.includes('Rodapé'));
    assert.ok(!content.text.includes('var x'));
});

test('Extraction: ignora mensagens de outro tipo sem responder', () => {
    const page = loadContentScript('<html><body>x</body></html>', 'https://exemplo.com/');
    let responded = false;
    page.listener({ type: 'OUTRA' }, {}, () => { responded = true; });
    assert.strictEqual(responded, false);
});

// --- AIService com mock de LanguageModel ---

function mockLanguageModel(overrides = {}) {
    const calls = { create: [], availability: [] };
    globalThis.LanguageModel = {
        availability: async (opts) => { calls.availability.push(opts); return overrides.availability ?? 'available'; },
        create: async (opts) => {
            calls.create.push(opts);
            return {
                destroy() {},
                promptStreaming: async () => (async function* () { yield 'ok'; })()
            };
        }
    };
    return calls;
}

test('AIService: checkAvailability retorna estado e falha quando indisponível', async () => {
    const calls = mockLanguageModel({ availability: 'downloadable' });
    const svc = new AIService();
    assert.strictEqual(await svc.checkAvailability(), 'downloadable');
    assert.ok(calls.availability[0].expectedOutputs, 'Usa expectedOutputs');

    mockLanguageModel({ availability: 'unavailable' });
    await assert.rejects(() => new AIService().checkAvailability(), /not supported/);

    delete globalThis.LanguageModel;
    await assert.rejects(() => new AIService().checkAvailability(), /not available/);
});

test('AIService: cria sessão com initialPrompts e aceita system prompt', async () => {
    const calls = mockLanguageModel();
    const svc = new AIService();
    const stream = await svc.summarize('Título', 'Texto', 'normal');
    let out = '';
    for await (const chunk of stream) out += chunk;

    assert.strictEqual(out, 'ok');
    const opts = calls.create[0];
    assert.deepStrictEqual(opts.initialPrompts[0].role, 'system');
    assert.ok(!('systemPrompt' in opts), 'Não usa a API antiga systemPrompt');
    assert.strictEqual(typeof opts.monitor, 'function');
});

test('AIService: retorna fallback após falhas repetidas', async () => {
    globalThis.LanguageModel = {
        availability: async () => 'available',
        create: async () => { throw new Error('falha simulada'); }
    };
    const svc = new AIService();
    const result = await svc.answerQuestion('texto', 'pergunta');
    assert.match(result, /Desculpe/);
});

// --- TranslationService com mock das APIs nativas ---

test('TranslationService: sem API Translator devolve o texto original', async () => {
    delete globalThis.Translator;
    delete globalThis.LanguageDetector;
    const svc = new TranslationService();
    assert.strictEqual(await svc.translate('Hello world'), 'Hello world');
});

test('TranslationService: detecta idioma e traduz com availability() antes de create()', async () => {
    const calls = [];
    globalThis.LanguageDetector = {
        availability: async () => 'available',
        create: async () => ({ detect: async () => [{ detectedLanguage: 'en', confidence: 0.9 }] })
    };
    globalThis.Translator = {
        availability: async (o) => { calls.push(o); return 'available'; },
        create: async (o) => { calls.push(o); return { translate: async (t) => `PT:${t}` }; }
    };
    const out = await new TranslationService().translate('Hello');
    assert.strictEqual(out, 'PT:Hello');
    assert.deepStrictEqual(calls[0], { sourceLanguage: 'en', targetLanguage: 'pt' });
    delete globalThis.Translator;
    delete globalThis.LanguageDetector;
});

test('Extraction: ignora barras laterais (aside)', async () => {
    const page = loadContentScript('<html><body><aside>Relacionados</aside><p>Texto</p></body></html>', 'https://exemplo.com/');
    const content = await page.request('GET_PAGE_CONTENT');
    assert.strictEqual(content.text, 'Texto');
});
