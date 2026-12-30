import { selectContext } from './context.js';
import { splitText } from './chunking.js';

// Orçamentos em caracteres (aproximação conservadora da janela de contexto do Gemini Nano).
export const MAX_INPUT_CHARS = 12000;
const PART_CHARS = 10000;
const MIN_SPLIT_CHARS = 1000;
const MAX_PASSES = 3;

const EXPECTED_LANGUAGE = 'en';

const SYSTEM_PROMPT = `You are a helpful assistant that summarizes web pages.
Always return your response in a clear, structured format.
If the user asks for a summary, provide 2-3 paragraphs followed by a "Key Points" list.`;

export class AIService {
    constructor() {
        this.session = null;
        this.abortController = null;
        this.onDownloadProgress = null;
        this.questionContext = null;
    }

    _hasLanguageModel() {
        return typeof LanguageModel !== 'undefined';
    }

    _expectedOutputs() {
        return [{ type: 'text', languages: [EXPECTED_LANGUAGE] }];
    }

    async checkAvailability() {
        if (!this._hasLanguageModel()) {
            throw new Error("Prompt API (Gemini Nano) is not available. Check chrome://flags.");
        }

        const availability = await LanguageModel.availability({
            expectedOutputs: this._expectedOutputs()
        });

        if (availability === 'unavailable') {
            throw new Error("AI Model is not supported on this device.");
        }
        return availability; // 'available' | 'downloadable' | 'downloading'
    }

    async _retry(fn, signal, retries = 2) {
        let lastError;
        for (let i = 0; i <= retries; i++) {
            signal?.throwIfAborted(); // pedido cancelado não tenta de novo
            try {
                return await fn();
            } catch (error) {
                signal?.throwIfAborted();
                lastError = error;
                if (error.name === 'AbortError' || error.name === 'QuotaExceededError') throw error;
                console.warn(`AI attempt ${i + 1} failed:`, error);
                if (i < retries) {
                    await new Promise(r => setTimeout(r, 1000 * (i + 1))); // Exponential backoff
                }
            }
        }
        throw lastError;
    }

    async _withRetry(fn, signal) {
        try {
            return await this._retry(fn, signal);
        } catch (error) {
            if (error.name === 'AbortError') throw error;
            console.error("All AI attempts failed. Using fallback.", error);
            return "Desculpe, não foi possível processar o conteúdo no momento. Por favor, tente novamente em instantes.";
        }
    }

    async _createSession(systemPrompt, signal) {
        this.questionContext = null;
        if (this.session) {
            this.session.destroy();
            this.session = null;
        }

        const session = await this._newSession(systemPrompt, signal);
        if (signal?.aborted) {
            session.destroy(); // não sobrescreve a sessão de um pedido mais novo
            signal.throwIfAborted();
        }
        this.session = session;
        return session;
    }

    async _newSession(systemPrompt, signal) {
        const options = {
            signal,
            expectedOutputs: this._expectedOutputs(),
            monitor: (m) => {
                m.addEventListener('downloadprogress', (e) => {
                    if (this.onDownloadProgress) {
                        const progress = Math.round((e.loaded / e.total) * 100);
                        this.onDownloadProgress(progress);
                    }
                });
            }
        };

        if (systemPrompt) {
            options.initialPrompts = [{ role: 'system', content: systemPrompt }];
        }

        return await LanguageModel.create(options);
    }

    /** Cancela a solicitação anterior e devolve o sinal da nova. */
    beginRequest() {
        this.abort();
        this.abortController = new AbortController();
        return this.abortController.signal;
    }

    async _condensePart(title, part, instructions, signal) {
        signal.throwIfAborted();
        const preferences = instructions.trim() ? `\nKeep details relevant to: ${instructions.trim()}` : '';
        try {
            return await this._retry(async () => {
                signal.throwIfAborted();
                const session = await this._newSession(SYSTEM_PROMPT, signal);
                try {
                    return await session.prompt(
                        `Write short factual notes (at most 120 words) about this part of the page "${title}".${preferences}\nContent: ${part}`,
                        { signal });
                } finally {
                    session.destroy();
                }
            }, signal);
        } catch (error) {
            if (error.name !== 'QuotaExceededError' || part.length <= MIN_SPLIT_CHARS) throw error;
            const notes = [];
            for (const half of splitText(part, Math.ceil(part.length / 2))) {
                notes.push(await this._condensePart(title, half, instructions, signal));
            }
            return notes.join('\n');
        }
    }

    /**
     * Páginas longas: resume por partes (quantas passagens forem necessárias, até o limite)
     * para que o texto inteiro caiba no resumo final. Textos curtos voltam intactos.
     */
    async condense(title, text, instructions, signal, onProgress) {
        let current = text;
        for (let pass = 0; pass < MAX_PASSES && current.length > MAX_INPUT_CHARS; pass++) {
            const parts = splitText(current, PART_CHARS);
            const notes = [];
            for (const [index, part] of parts.entries()) {
                onProgress?.(index + 1, parts.length);
                notes.push(await this._condensePart(title, part, instructions, signal));
            }
            signal.throwIfAborted();
            current = notes.join('\n');
        }
        return current.slice(0, MAX_INPUT_CHARS);
    }

    async summarize(title, text, mode = 'normal', instructions = '', onProgress) {
        if (typeof instructions !== 'string' || instructions.length > 1000) {
            throw new Error('Use até 1.000 caracteres nas instruções de resumo.');
        }
        const signal = this.beginRequest();

        const buildPrompt = content => ({
            technical: `Summarize this technical content for a developer audience. Title: "${title}". Content: ${content}`,
            normal: `Summarize this content clearly and concisely. Title: "${title}". Content: ${content}`,
            eli5: `Explain this content as if talking to a 10-year-old. Title: "${title}". Content: ${content}`,
            actions: `Extract action items and next steps from this content. Title: "${title}". Content: ${content}`
        });

        let condensed;
        return this._withRetry(async () => {
            condensed ??= await this.condense(title, text, instructions, signal, onProgress);
            const prompts = buildPrompt(condensed);
            const session = await this._createSession(SYSTEM_PROMPT, signal);
            const prompt = (prompts[mode] || prompts.normal) + (instructions.trim()
                ? `\n\nUser summary preferences: ${instructions.trim()}\nKeep the summary grounded in the page content.` : '');
            return await session.promptStreaming(prompt, { signal });
        }, signal);
    }

    async answerQuestion(pageText, question) {
        const signal = this.beginRequest();

        return this._withRetry(async () => {
            const reuse = this.session && this.questionContext === pageText;
            const session = reuse ? this.session : await this._createSession(undefined, signal);
            this.questionContext = pageText;
            const context = selectContext(pageText, question);
            const prompt = reuse
                ? `Additional excerpts from the same page: ${context}\nFollow-up question: ${question}\nAnswer based ONLY on the supplied page context. If unknown, say you don't know.`
                : `Context: ${context}\n\nQuestion: ${question}\n\nAnswer based ONLY on the context above. If the answer is not in the context, say you don't know.`;

            try {
                return await session.promptStreaming(prompt, { signal });
            } catch (error) {
                if (error.name === 'QuotaExceededError') this.resetConversation();
                throw error;
            }
        }, signal);
    }

    /** A próxima pergunta abre uma sessão nova (janela de contexto cheia ou sessão com erro). */
    resetConversation() {
        this.questionContext = null;
    }

    abort() {
        if (this.abortController) {
            this.abortController.abort();
            this.abortController = null;
        }
    }

    setDownloadProgressCallback(callback) {
        this.onDownloadProgress = callback;
    }
}
