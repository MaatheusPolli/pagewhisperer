import { AIService } from '../services/aiService.js';
import { TranslationService } from '../services/translationService.js';
import { SummarizerService } from '../services/summarizerService.js';
import { formatMarkdown, calculateTimeSaved } from '../services/formatService.js';

const aiService = new AIService();
const translationService = new TranslationService();
const summarizerService = new SummarizerService();
const HISTORY_LIMIT = 5;

// UI Elements
const elements = {
    summarizeBtn: document.getElementById('summarize-btn'),
    resetBtn: document.getElementById('reset-btn'),
    translateToggle: document.getElementById('translate-toggle'),
    copyBtn: document.getElementById('copy-btn'),
    exportBtn: document.getElementById('export-btn'),
    qaBtn: document.getElementById('qa-btn'),
    qaInput: document.getElementById('qa-input'),
    retryBtn: document.getElementById('retry-btn'),
    cancelBtn: document.getElementById('cancel-btn'),
    instructions: document.getElementById('summary-instructions'),
    nativeToggle: document.getElementById('native-summarizer'),

    welcomeScreen: document.getElementById('welcome-screen'),
    loadingScreen: document.getElementById('loading-screen'),
    resultScreen: document.getElementById('result-screen'),
    errorScreen: document.getElementById('error-screen'),

    summaryOutput: document.getElementById('summary-output'),
    qaOutput: document.getElementById('qa-output'),
    loadingText: document.getElementById('loading-text'),
    progressContainer: document.getElementById('progress-container'),
    progressFill: document.getElementById('progress-fill'),
    progressText: document.getElementById('progress-text'),
    errorMessage: document.getElementById('error-message'),
    statusDot: document.getElementById('status-dot'),

    modeBtns: document.querySelectorAll('.mode-btn'),
    historySection: document.getElementById('history-section'),
    historyList: document.getElementById('history-list')
};

let currentPageContent = null;
let currentSummary = '';
let currentTitle = '';
let translatedFrom = null; // texto original enquanto a tradução está visível
let runId = 0; // descarta atualizações de solicitações canceladas ou substituídas
let currentMode = 'normal';

// --- Helpers ---

// --- Logic ---

async function init() {
    try {
        const availability = await aiService.checkAvailability();
        elements.statusDot.classList.add('ready');

        if (availability === 'downloadable' || availability === 'downloading') {
            elements.progressContainer.classList.remove('hidden');
        }

        aiService.setDownloadProgressCallback((progress) => {
            elements.progressContainer.classList.remove('hidden');
            elements.progressFill.style.width = `${progress}%`;
            elements.progressText.textContent = `${progress}% (Baixando modelo...)`;
            if (progress === 100) {
                setTimeout(() => elements.progressContainer.classList.add('hidden'), 2000);
            }
        });

        loadHistory();
    } catch (error) {
        showError(error.message);
        elements.statusDot.classList.add('error');
    }
}

// Event Listeners
elements.summarizeBtn.addEventListener('click', handleSummarize);
elements.resetBtn.addEventListener('click', goHome);
elements.retryBtn.addEventListener('click', goHome);
elements.cancelBtn.addEventListener('click', goHome);
elements.qaBtn.addEventListener('click', handleQA);
elements.translateToggle.addEventListener('click', handleTranslation);
elements.copyBtn.addEventListener('click', handleCopy);
elements.exportBtn.addEventListener('click', handleExport);

elements.modeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        elements.modeBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentMode = btn.dataset.mode;
    });
});

function goHome() {
    runId++;
    aiService.abort();
    showScreen('welcome');
    loadHistory();
}

function resetResult(title) {
    currentTitle = title;
    currentSummary = '';
    translatedFrom = null;
    elements.translateToggle.disabled = false;
    elements.translateToggle.textContent = 'Traduzir para PT';
    elements.summaryOutput.innerHTML = '';
    elements.qaOutput.innerHTML = '';
    elements.qaOutput.classList.add('hidden');
}

async function handleSummarize() {
    const run = ++runId;
    aiService.abort();
    showScreen('loading');
    elements.loadingText.textContent = 'Lendo página...';

    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const mode = currentMode;
        const instructions = elements.instructions.value.trim();
        const useNative = elements.nativeToggle.checked && summarizerService.supportsMode(mode);

        // O conteúdo é lido mesmo com cache, para o Q&A responder sobre o texto real.
        const response = await chrome.runtime.sendMessage({
            type: 'REQUEST_PAGE_CONTENT',
            tabId: tab.id
        });
        if (run !== runId) return;
        if (response.error) throw new Error(response.error);
        currentPageContent = response;

        // Cache Check: foco e motor de resumo fazem parte da chave
        let cacheKey = `cache_${tab.url}_${mode}`;
        if (instructions || useNative) cacheKey += `_${JSON.stringify([instructions, useNative])}`;
        const cached = await chrome.storage.local.get(cacheKey);
        if (run !== runId) return;

        if (cached[cacheKey]) {
            resetResult(response.title);
            displayResult(cached[cacheKey]);
            return;
        }

        elements.loadingText.textContent = 'Destilando conhecimento...';
        const stream = await createSummaryStream(response, mode, instructions, useNative);
        if (run !== runId) return;

        resetResult(response.title);
        showScreen('result');

        if (typeof stream === 'string') {
            displayResult(stream);
            return;
        }
        elements.translateToggle.disabled = true; // só traduz o resumo completo
        for await (const chunk of stream) {
            if (run !== runId) return;
            currentSummary += chunk;
            // Append chunk and format (simple streaming update)
            elements.summaryOutput.innerHTML = formatMarkdown(currentSummary);
            elements.summaryOutput.scrollTop = elements.summaryOutput.scrollHeight;
        }
        await finalizeResult(currentSummary, cacheKey);
        if (run === runId) elements.translateToggle.disabled = false;

    } catch (error) {
        if (run === runId && error.name !== 'AbortError') {
            showError(error.message);
        }
    }
}

async function createSummaryStream({ title, text }, mode, instructions, useNative) {
    const onProgress = (part, total) => {
        elements.loadingText.textContent = `Página longa: lendo parte ${part} de ${total}...`;
    };

    if (useNative) {
        const signal = aiService.beginRequest();
        try {
            const content = await aiService.condense(title, text, instructions, signal, onProgress);
            const stream = await summarizerService.summarize(title, content, mode, instructions, signal);
            if (stream) return stream;
        } catch (error) {
            if (error.name === 'AbortError') throw error;
            console.warn('Summarizer API falhou; usando a Prompt API.', error);
        }
        signal.throwIfAborted(); // cancelado: não recomeça pela Prompt API
    }

    return aiService.summarize(title, text, mode, instructions, onProgress);
}

function displayResult(text) {
    currentSummary = text;
    elements.summaryOutput.innerHTML = formatMarkdown(text);
    showScreen('result');
}

async function finalizeResult(text, cacheKey) {
    // Save to Cache
    await chrome.storage.local.set({ [cacheKey]: text });

    // Save to History
    await saveToHistory(currentPageContent.title, text);

    const timeSaved = calculateTimeSaved(currentPageContent.text, text);
    const badge = document.createElement('div');
    badge.className = 'time-saved-badge';
    badge.style.fontSize = '0.7rem';
    badge.style.color = 'var(--accent)';
    badge.style.marginTop = '8px';
    badge.innerHTML = `⏱️ Você economizou aproximadamente <strong>${timeSaved} min</strong> de leitura!`;
    elements.summaryOutput.appendChild(badge);
}

async function handleCopy() {
    try {
        await navigator.clipboard.writeText(visibleSummary());
        const originalContent = elements.copyBtn.innerHTML;
        elements.copyBtn.innerHTML = '✅';
        setTimeout(() => elements.copyBtn.innerHTML = originalContent, 2000);
    } catch (err) {
        console.error('Falha ao copiar:', err);
    }
}

function visibleSummary() {
    return translatedFrom === null ? currentSummary : translatedFrom.translated;
}

function handleExport() {
    const blob = new Blob([visibleSummary()], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `whisper-${currentTitle.slice(0, 20) || 'page'}.md`;
    a.click();
    URL.revokeObjectURL(url);
}

// History Logic
async function saveToHistory(title, summary) {
    const { history = [] } = await chrome.storage.local.get('history');

    const newItem = {
        title,
        summary,
        date: new Date().toISOString(),
        id: Date.now()
    };

    const updatedHistory = [newItem, ...history.filter(h => h.title !== title).slice(0, HISTORY_LIMIT - 1)];
    await chrome.storage.local.set({ history: updatedHistory });
}

async function loadHistory() {
    const { history = [] } = await chrome.storage.local.get('history');
    if (history.length === 0) {
        elements.historySection.classList.add('hidden');
        return;
    }

    elements.historySection.classList.remove('hidden');
    elements.historyList.innerHTML = '';

    history.slice(0, HISTORY_LIMIT).forEach(item => {
        const div = document.createElement('div');
        div.className = 'history-item';

        // Título vem da página (não confiável): sempre via textContent
        const titleEl = document.createElement('div');
        titleEl.className = 'history-item-title';
        titleEl.textContent = item.title;

        const dateEl = document.createElement('div');
        dateEl.className = 'history-item-date';
        dateEl.textContent = new Date(item.date).toLocaleDateString();

        div.append(titleEl, dateEl);
        div.onclick = () => {
            runId++;
            aiService.abort();
            // O histórico guarda só o resumo: sem o texto da página não há Q&A.
            currentPageContent = null;
            resetResult(item.title);
            displayResult(item.summary);
        };
        elements.historyList.appendChild(div);
    });
}

async function handleQA() {
    const question = elements.qaInput.value.trim();
    if (!question) return;

    elements.qaOutput.classList.remove('hidden');
    if (!currentPageContent) {
        elements.qaOutput.textContent = 'Este resumo veio do histórico. Abra a página e resuma novamente para fazer perguntas.';
        return;
    }
    elements.qaOutput.innerHTML = '<em>Consultando a página...</em>';

    try {
        const stream = await aiService.answerQuestion(currentPageContent.text, question);
        let answer = '';
        elements.qaOutput.innerHTML = '';

        for await (const chunk of stream) {
            answer += chunk;
            elements.qaOutput.innerHTML = formatMarkdown(answer);
            elements.qaOutput.scrollTop = elements.qaOutput.scrollHeight;
        }
    } catch (error) {
        if (error.name === 'AbortError') return; // substituída ou cancelada
        aiService.resetConversation();
        elements.qaOutput.textContent = 'Erro: ' + error.message;
    }
}

async function handleTranslation() {
    if (!currentSummary) return;

    if (translatedFrom !== null) {
        elements.summaryOutput.innerHTML = translatedFrom.html;
        elements.translateToggle.textContent = 'Traduzir para PT';
        translatedFrom = null;
        return;
    }

    const run = runId;
    const html = elements.summaryOutput.innerHTML;
    elements.summaryOutput.innerHTML = '<em>Traduzindo resumo...</em>';
    elements.translateToggle.disabled = true;

    try {
        const translated = await translationService.translate(currentSummary);
        if (run !== runId) return;
        translatedFrom = { html, translated };
        elements.summaryOutput.innerHTML = formatMarkdown(translated);
        elements.translateToggle.textContent = 'Original';
    } catch (error) {
        elements.summaryOutput.innerHTML = html;
        alert('Erro na tradução: ' + error.message);
    } finally {
        if (run === runId) elements.translateToggle.disabled = false;
    }
}

function showScreen(screen) {
    elements.welcomeScreen.classList.add('hidden');
    elements.loadingScreen.classList.add('hidden');
    elements.resultScreen.classList.add('hidden');
    elements.errorScreen.classList.add('hidden');

    elements[`${screen}Screen`].classList.remove('hidden');
}

function showError(msg) {
    showScreen('error');
    elements.errorMessage.textContent = msg;
}

init();
