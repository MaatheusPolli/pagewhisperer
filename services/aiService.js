const EXPECTED_LANGUAGE = 'en';

const SYSTEM_PROMPT = `You are a helpful assistant that summarizes web pages.
Always return your response in a clear, structured format.
If the user asks for a summary, provide 2-3 paragraphs followed by a "Key Points" list.`;

export class AIService {
    constructor() {
        this.session = null;
        this.abortController = null;
        this.onDownloadProgress = null;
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

    async _withRetry(fn, retries = 2) {
        let lastError;
        for (let i = 0; i <= retries; i++) {
            try {
                return await fn();
            } catch (error) {
                lastError = error;
                if (error.name === 'AbortError') throw error;
                console.warn(`AI attempt ${i + 1} failed:`, error);
                if (i < retries) {
                    await new Promise(r => setTimeout(r, 1000 * (i + 1))); // Exponential backoff
                }
            }
        }
        console.error("All AI attempts failed. Using fallback.", lastError);
        return "Desculpe, não foi possível processar o conteúdo no momento. Por favor, tente novamente em instantes.";
    }

    async _createSession(systemPrompt) {
        if (this.session) {
            this.session.destroy();
            this.session = null;
        }

        const options = {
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

        this.session = await LanguageModel.create(options);
        return this.session;
    }

    async summarize(title, text, mode = 'normal') {
        this.abort();
        this.abortController = new AbortController();

        const prompts = {
            technical: `Summarize this technical content for a developer audience. Title: "${title}". Content: ${text}`,
            normal: `Summarize this content clearly and concisely. Title: "${title}". Content: ${text}`,
            eli5: `Explain this content as if talking to a 10-year-old. Title: "${title}". Content: ${text}`,
            actions: `Extract action items and next steps from this content. Title: "${title}". Content: ${text}`
        };

        return this._withRetry(async () => {
            const session = await this._createSession(SYSTEM_PROMPT);
            const prompt = prompts[mode] || prompts.normal;
            return await session.promptStreaming(prompt, {
                signal: this.abortController.signal
            });
        });
    }

    async answerQuestion(pageText, question) {
        this.abort();
        this.abortController = new AbortController();

        return this._withRetry(async () => {
            const session = await this._createSession();
            const prompt = `Context: ${pageText.slice(0, 5000)}\n\nQuestion: ${question}\n\nAnswer based ONLY on the context above. If the answer is not in the context, say you don't know.`;

            return await session.promptStreaming(prompt, {
                signal: this.abortController.signal
            });
        });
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
