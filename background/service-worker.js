const CONTENT_SCRIPT_FILES = ['content/content-script.js'];

chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ tabId: tab.id });
});

function sendToTab(tabId) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, { type: 'GET_PAGE_CONTENT' }, (content) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(content);
      }
    });
  });
}

// Injeção sob demanda: o content script só é carregado na aba quando o usuário pede o resumo
// (permissão activeTab + scripting), em vez de rodar em todas as páginas.
async function requestPageContent(tabId) {
  try {
    return await sendToTab(tabId);
  } catch (_firstError) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_SCRIPT_FILES });
      return await sendToTab(tabId);
    } catch (_secondError) {
      return { error: 'Não foi possível ler esta página. Atualize a página ou use uma página comum (páginas do sistema do Chrome não são acessíveis).' };
    }
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'REQUEST_PAGE_CONTENT') {
    const targetTabId = msg.tabId || sender.tab?.id;

    if (!targetTabId) {
      sendResponse({ error: 'No active tab found' });
      return true;
    }

    requestPageContent(targetTabId).then(sendResponse);
    return true; // Mantém o canal aberto para resposta assíncrona
  }
});
