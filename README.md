# 🔎 PageWhisperer — Resumidor de Páginas com IA Nativa (Chrome Extension)

![Status](https://img.shields.io/badge/Status-Beta--V1.1-brightgreen)
![Versão](https://img.shields.io/badge/Versão-1.1.0-blue)
![Licença](https://img.shields.io/badge/Licença-MIT%20pessoal%20%2B%20comercial-yellow)
![Chrome AI](https://img.shields.io/badge/Chrome%20Built--in%20AI-Gemini%20Nano-blue)

**PageWhisperer** é uma extensão para Google Chrome (Manifest V3) que injeta um painel lateral inteligente em qualquer página da web. Utilizando o **Gemini Nano** (IA nativa do Chrome), a ferramenta oferece resumos estruturados, extração de pontos-chave e uma interface de Q&A (perguntas e respostas) — tudo processado 100% localmente e offline.

---

## 🚀 Novidades da Versão 1.1.0

- **Extração Inteligente (Readability-style)**: Agora a extensão ignora menus, anúncios e sidebars automaticamente, focando apenas no conteúdo principal da página.
- **Histórico Local de Resumos**: Acesse seus últimos 5 resumos diretamente na tela inicial, salvos de forma privada no seu navegador.
- **Ferramentas de Exportação**: 
  - **Copiar**: Botão dedicado para copiar o resumo para a área de transferência com feedback visual.
  - **Exportar MD**: Baixe o resumo formatado em Markdown (.md) para seu Notion ou Obsidian.
- **Atalhos de Teclado**: Abra o painel instantaneamente com `Ctrl+Shift+P` (Windows/Linux) ou `Cmd+Shift+P` (Mac).
- **Feedback de Download**: Acompanhe o progresso real do download do modelo Gemini Nano diretamente na interface.
- **Detecção de Idioma Automática**: Tradução inteligente que detecta o idioma de origem da página antes de traduzir para PT-BR.
- **Resiliência e Confiabilidade**: Sistema de auto-retry (2 tentativas) e fallback neutro para garantir que você nunca fique sem resposta.

---

## 🚀 Funcionalidades Principais

- **Resumo em 4 Modos**:
  - `Normal`: Resumo executivo claro e conciso.
  - `Técnico`: Focado em arquitetura, código e especificações (para desenvolvedores).
  - `ELI5`: Explicação simplificada (Explain Like I'm 5) com analogias.
  - `Ações`: Extração de decisões, tarefas e próximos passos.
- **Interface de Q&A**: Tire dúvidas específicas sobre o conteúdo da aba ativa.
- **Tradução Inteligente**: Tradução instantânea para Português (PT-BR) via Chrome Translator API com detecção automática.
- **Páginas Longas**: Acima de 12.000 caracteres, a página é resumida por partes (com progresso e botão Cancelar) antes do resumo final.
- **Summarizer API (experimental)**: Opção desligada por padrão que gera os modos Normal e Técnico com a API nativa do Chrome (138+), em inglês. Se não estiver disponível, a extensão usa a Prompt API.
- **Privacidade Total**: O conteúdo da página nunca sai do seu navegador. Processamento 100% local.

---

## 📋 Pré-requisitos (Configuração do Ambiente)

Como o projeto utiliza APIs experimentais do Chrome, é necessário habilitar as seguintes flags em `chrome://flags`:

1.  **Prompt API for Gemini Nano**: `#prompt-api-for-gemini-nano` → `Enabled`
2.  **Translation API**: `#translation-api` → `Enabled`
3.  **Language Detection API**: `#language-detector-api` → `Enabled`
4.  **Optimization Guide On-Device Model**: `#optimization-guide-on-device-model` → `Enabled BypassPrefRequirement`

**Reinicie o Chrome** após habilitar. O download do modelo (~1.5GB) ocorrerá automaticamente no primeiro uso.

---

## 🛠️ Instalação (Modo Desenvolvedor)

1.  Clone este repositório: `git clone https://github.com/MaatheusPolli/pagewhisperer.git`
2.  Abra o Chrome e acesse `chrome://extensions/`.
3.  Ative o **Modo do desenvolvedor** (canto superior direito).
4.  Clique em **Carregar sem compactação** e selecione a pasta raiz do projeto.
5.  Fixe o ícone do PageWhisperer na sua barra de ferramentas.

## 📂 Estrutura

```text
├── manifest.json                 Manifest V3 (side panel, atalho Ctrl+Shift+P)
├── icons/                        ícones 16, 48 e 128 px
├── background/service-worker.js  abre o painel, injeta o content script sob demanda
├── content/content-script.js     extrai o conteúdo principal da página
├── sidepanel/                    panel.html, panel.js, panel.css
├── services/                     IA, resumo por partes, Summarizer API, contexto do Q&A, tradução, formatação
└── tests/                        node --test + jsdom (serviços e painel, com APIs simuladas)
```

## 🧪 Testes

```bash
npm install
npm test              # node --test
npm run test:coverage
```

## 👤 Autor

Matheus Gasparotto Polli

## Licença

Este projeto usa **licença dupla**. O texto completo está em [LICENSE](LICENSE).

- **Uso pessoal, educacional e não comercial:** livre, nos termos da licença MIT (mantenha o aviso de copyright).
- **Uso comercial:** exige licença comercial. Isso inclui usar em produto ou serviço comercial, vender acesso ou derivados, usar em atividades com fins lucrativos e implantar em empresas.

Contato para licença comercial: ma.polli@hotmail.com


## Continuidade de perguntas

Perguntas sobre o mesmo texto reutilizam a sessão em memória. Mudar o conteúdo ou gerar um resumo reinicia o contexto de Q&A. Validação local com API simulada; Gemini Nano real permanece para a etapa de integrações. O limite de 5.000 caracteres de contexto continua vigente; perguntas em páginas longas usam seleção lexical, com possibilidade de omissões.


O campo **Foco do resumo** permite instruções opcionais de até 1.000 caracteres antes de resumir. O serviço verifica o limite e mantém o modo escolhido como base. Preferências ficam apenas no painel aberto; não são persistidas. Testes usam API simulada; inspeção visual na extensão e modelo real continuam pendentes.


## Perguntas sobre páginas longas

Q&A seleciona até quatro trechos de 1.200 caracteres pelas palavras da pergunta, com sobreposição de 200 e limite final de 5.000 caracteres. Sem correspondência, usa o início. Trechos podem omitir informação relevante; não é busca semântica.

Perguntas exigem um resumo gerado a partir da página aberta; resumos reabertos pelo histórico não guardam o texto original.

## Resumo de páginas longas

O texto é dividido em partes de até 10.000 caracteres; cada parte vira notas curtas e as notas alimentam o resumo final (até três passagens, com corte no limite de 12.000 caracteres). Páginas muito grandes demoram proporcionalmente mais e detalhes podem se perder. Limites em caracteres são uma aproximação da janela do modelo; a validação com o Gemini Nano real está pendente.
