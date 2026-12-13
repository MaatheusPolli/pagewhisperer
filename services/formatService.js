/**
 * Escapa HTML primeiro e só depois aplica a formatação Markdown mínima.
 * Usado com innerHTML: a entrada (página ou modelo) é tratada como não confiável.
 */
export function formatMarkdown(text) {
    // 1. Escapa entidades HTML para impedir XSS
    const escaped = String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');

    // 2. Aplica a formatação sobre o texto já escapado
    return escaped
        .replace(/^### (.*$)/gim, '<h3>$1</h3>')
        .replace(/^## (.*$)/gim, '<h2>$1</h2>')
        .replace(/^# (.*$)/gim, '<h1>$1</h1>')
        .replace(/^\* (.*$)/gim, '<li>$1</li>')
        .replace(/^\- (.*$)/gim, '<li>$1</li>')
        .replace(/\*\*(.*)\*\*/gim, '<strong>$1</strong>')
        .replace(/\*(.*)\*/gim, '<em>$1</em>')
        .replace(/\n/gim, '<br>');
}

/**
 * Estimativa de tempo economizado (200 palavras por minuto), mínimo de 1 minuto.
 */
export function calculateTimeSaved(originalText, summaryText) {
    const originalWords = originalText.trim().split(/\s+/).length;
    const summaryWords = summaryText.trim().split(/\s+/).length;
    return Math.max(1, Math.round((originalWords - summaryWords) / 200));
}
