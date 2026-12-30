/**
 * Caminho experimental com a Summarizer API nativa do Chrome, usado somente por opção do usuário.
 * Devolve null quando o modo ou o dispositivo não são atendidos, para o chamador usar a Prompt API.
 */
const MODES = {
    normal: { type: 'tldr', length: 'long' },
    technical: { type: 'key-points', length: 'long' }
};

export class SummarizerService {
    supportsMode(mode) {
        return Object.hasOwn(MODES, mode);
    }

    async summarize(title, text, mode, instructions = '', signal) {
        if (!this.supportsMode(mode) || typeof Summarizer === 'undefined') return null;

        // Português ainda não é idioma de saída suportado: gera em inglês e usa o botão de tradução.
        const options = { ...MODES[mode], format: 'markdown', outputLanguage: 'en' };
        if (await Summarizer.availability(options) === 'unavailable') return null;

        const summarizer = await Summarizer.create({
            ...options,
            signal,
            sharedContext: `Web page titled "${title}".${instructions.trim() ? ` Reader preferences: ${instructions.trim()}` : ''}`
        });

        return (async function* () {
            try {
                yield* summarizer.summarizeStreaming(text, { signal });
            } finally {
                summarizer.destroy();
            }
        })();
    }
}
