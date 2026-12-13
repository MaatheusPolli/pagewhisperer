/**
 * Tradução e detecção de idioma com as APIs nativas do Chrome:
 * globais `LanguageDetector` e `Translator`, com `availability()` antes de `create()`.
 */
export class TranslationService {
    _hasDetector() {
        return typeof LanguageDetector !== 'undefined';
    }

    _hasTranslator() {
        return typeof Translator !== 'undefined';
    }

    async detectLanguage(text) {
        if (!this._hasDetector()) {
            return 'en'; // Fallback para EN se o detector não existir
        }

        try {
            const availability = await LanguageDetector.availability();
            if (availability === 'unavailable') return 'en';

            const detector = await LanguageDetector.create();
            const results = await detector.detect(text.slice(0, 1000));
            return results[0]?.detectedLanguage || 'en';
        } catch (error) {
            console.warn('Language detection failed:', error);
            return 'en';
        }
    }

    async translate(text, targetLang = 'pt') {
        if (!this._hasTranslator()) {
            console.warn('Translator API not available');
            return text;
        }

        try {
            const sourceLang = await this.detectLanguage(text);
            if (sourceLang === targetLang) return text;

            const options = { sourceLanguage: sourceLang, targetLanguage: targetLang };
            const availability = await Translator.availability(options);

            if (availability === 'unavailable') {
                console.warn(`Translation pair ${sourceLang}->${targetLang} not available.`);
                return text;
            }

            const translator = await Translator.create(options);
            return await translator.translate(text);
        } catch (error) {
            console.error('Translation failed:', error);
            return text;
        }
    }
}
