import test from 'node:test';
import assert from 'node:assert/strict';
import { SummarizerService } from '../services/summarizerService.js';

function mockSummarizer(availability = 'available') {
    const log = { created: [], inputs: [], destroyed: 0 };
    globalThis.Summarizer = {
        availability: async () => availability,
        create: async options => {
            log.created.push(options);
            return {
                destroy() { log.destroyed++; },
                summarizeStreaming(text) { log.inputs.push(text); return (async function* () { yield 'native'; })(); }
            };
        }
    };
    return log;
}
const read = async stream => { let out = ''; for await (const c of stream) out += c; return out; };

test('returns null for unsupported modes, missing API or unavailable model', async () => {
    const service = new SummarizerService();
    delete globalThis.Summarizer;
    assert.equal(await service.summarize('T', 'text', 'normal'), null);
    try {
        mockSummarizer();
        assert.equal(await service.summarize('T', 'text', 'eli5'), null);
        assert.equal(await service.summarize('T', 'text', 'actions'), null);
        mockSummarizer('unavailable');
        assert.equal(await service.summarize('T', 'text', 'normal'), null);
    } finally { delete globalThis.Summarizer; }
});

test('streams native summary with title and preferences, then releases it', async () => {
    const log = mockSummarizer();
    try {
        const stream = await new SummarizerService().summarize('Title', 'page text', 'technical', 'dates');
        assert.equal(await read(stream), 'native');
        assert.equal(log.created[0].type, 'key-points');
        assert.equal(log.created[0].outputLanguage, 'en');
        assert.match(log.created[0].sharedContext, /Title[\s\S]*dates/);
        assert.deepEqual(log.inputs, ['page text']);
        assert.equal(log.destroyed, 1);
    } finally { delete globalThis.Summarizer; }
});
