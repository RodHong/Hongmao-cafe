'use strict';

const aiIsCockpit = document.documentElement.dataset.aiMode === 'cockpit';
const aiHistoryKey = 'hongmao.exhibition.ai-test.last-success.v1';
const aiClock = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', dateStyle: 'medium', timeStyle: 'medium'
});
const aiFormatTime = value => aiTimestamp(value) ? aiClock.format(new Date(value)) : '缺少資料';
const aiSectionNames = {
  sales: '銷售及毛利分析', inventory: '庫存風險',
  workforce: '人力配置風險', customerService: '顧客服務與維修保養風險'
};
const aiPriorityText = { high: '高', medium: '中', low: '低' };
const aiPrompts = [
  '今天有哪些事情需要優先處理？',
  '目前庫存有哪些風險？',
  '今日營收表現如何？',
  '目前人力配置是否充足？',
  '有哪些顧客預約及售後案件需要注意？'
];
const aiRunButton = document.querySelector('#ai-run');
const aiRetryButton = document.querySelector('#ai-retry');
const aiQuestionForm = document.querySelector('#ai-question-form');
const aiQuestion = document.querySelector('#ai-question');
const aiAskButton = document.querySelector('#ai-ask');
const aiPromptList = document.querySelector('#ai-prompts');
const aiStatus = document.querySelector('#ai-status');
const aiQuestionStatus = document.querySelector('#ai-question-status');
const aiAnswer = document.querySelector('#ai-answer');
const aiResults = document.querySelector('#ai-results');
const aiAnswerMetrics = document.querySelector('#ai-answer-metrics');
const aiConnection = document.querySelector('#ai-connection');
const aiDisconnected = aiConnection.textContent;
const aiHistoryTime = document.querySelector('#ai-history-time');
let aiClient = createAiClient({ transport: aiTestTransport });
let aiBusy = false;
let aiSession = 0;
let aiLastAnalysis = readAiHistory();
let aiGeminiClient = null;
let aiActiveRequest = null;

function aiCanRun() {
  return aiIsCockpit ? Boolean(aiGeminiClient) && cockpitHandoff.canRun : Boolean(account?.canManage) && !managerPanel.hidden;
}

// A real session is supplied only by the isolated cockpit controller.
function setAiGeminiTestSession(getAccessToken, config = aiConfig) {
  clearAiSession();
  aiGeminiClient = config.endpoint && typeof getAccessToken === 'function'
    ? createGeminiTestClient(getAccessToken, config) : null;
  aiConnection.textContent = aiGeminiClient
    ? 'Gemini 真實模型測試入口已設定；只送出虛構展示資料，權限由服務端驗證。'
    : aiDisconnected;
  if (aiIsCockpit || !managerPanel.hidden) refreshAiMetadata();
  aiShowBusy(false);
}

for (const question of aiPrompts) {
  const button = element('button', question, 'logout');
  button.type = 'button';
  button.addEventListener('click', () => {
    if (!aiCanRun()) return;
    aiQuestion.value = question;
    aiQuestionForm.requestSubmit();
  });
  aiPromptList.append(button);
}

function readAiHistory() {
  try {
    if (aiIsCockpit || demoStore.scenario()) return null;
    const saved = JSON.parse(localStorage.getItem(aiHistoryKey));
    if (!saved || !aiTimestamp(saved.capturedAt) ||
        !(saved.updatedAt === null || aiTimestamp(saved.updatedAt))) return null;
    const result = validateAiResponse(saved.response, { requestId: saved.requestId, operation: 'analysis' }, 'test');
    return { ...saved, result };
  } catch {
    return null;
  }
}

function aiShowBusy(value) {
  aiBusy = value;
  document.querySelector('#ai-progress')?.toggleAttribute('hidden', !value);
  if (aiIsCockpit) document.querySelector('#manager-analysis').setAttribute('aria-busy', String(value));
  for (const control of [aiRunButton, aiRetryButton, aiAskButton, ...aiPromptList.children]) {
    control.disabled = value || (aiIsCockpit && !aiCanRun());
  }
}

function clearAiSession() {
  if (aiIsCockpit) cockpitHandoff.clear();
  aiGeminiClient = null;
  aiConnection.textContent = aiDisconnected;
  if (aiLastAnalysis?.mode === 'gemini-test') aiLastAnalysis = readAiHistory();
  resetAiResults();
}

function resetAiResults() {
  aiSession++;
  aiActiveRequest?.abort();
  aiActiveRequest = null;
  aiAnswerMetrics.hidden = true;
  if (aiIsCockpit) {
    aiLastAnalysis = null;
    aiAnswer.textContent = '';
    aiAnswerMetrics.textContent = '';
    renderAiHistory(null);
  }
  aiShowBusy(false);
  aiRetryButton.hidden = true;
  aiQuestionForm.reset();
  aiAnswer.hidden = true;
  localStatus(aiStatus, '');
  localStatus(aiQuestionStatus, '');
}

function refreshAiMetadata() {
  const sourceList = document.querySelector('#ai-sources');
  try {
    const imported = aiIsCockpit ? cockpitHandoff.preview() : null;
    const snapshot = imported ?? (aiIsCockpit && !cockpitHandoff.canRun ? null : aiSnapshotProvider.readSummary());
    document.querySelector('#ai-source').textContent = aiIsCockpit ? cockpitHandoff.source : '本機展示資料 · 可用';
    document.querySelector('#ai-date').textContent = snapshot?.displayDate ?? '—';
    document.querySelector('#ai-updated').textContent = aiFormatTime(snapshot?.sourceUpdatedAt);
    sourceList.replaceChildren(...(snapshot ? Object.values(aiSources) : []).map(source =>
      element('li', source.label + ' · ' + (source.state === 'available' ? '可用' : '缺少資料'))));
    renderAiHistory(snapshot?.sourceUpdatedAt, Boolean(snapshot) && (!aiIsCockpit || cockpitHandoff.canRun));
  } catch {
    document.querySelector('#ai-source').textContent = '本機展示資料 · 讀取失敗';
    document.querySelector('#ai-date').textContent = '—';
    document.querySelector('#ai-updated').textContent = '缺少資料';
    sourceList.replaceChildren(element('li', '本機資料不可用，請檢查展示資料。'));
    renderAiHistory(null, false);
  }
}

function aiCustomerText(value) {
  return value.replace(/展示快照/g, '展示資料').replace(/(?:營運)?快照/g, '營運資料');
}

function renderAiHistory(updatedAt, sourceAvailable = true) {
  aiResults.replaceChildren();
  if (!aiLastAnalysis) {
    aiHistoryTime.textContent = '本機尚無分析紀錄。';
    return;
  }
  const { result, capturedAt, updatedAt: previousUpdate } = aiLastAnalysis;
  const freshness = !sourceAvailable ? ' · 目前來源不可用'
    : updatedAt !== previousUpdate ? ' · 來源已變更，請重新分析' : '';
  const gemini = aiLastAnalysis.mode === 'gemini-test';
  aiHistoryTime.textContent = (gemini ? 'Gemini 真實模型測試回應 · 展示資料 ' : '測試回應（本機規則式） ') + aiFormatTime(result.generatedAt) +
    '（台北） · 資料整理時間 ' + aiFormatTime(capturedAt) + freshness;
  const sections = [
    ['營運摘要', [result.summary]],
    ...Object.entries(aiSectionNames).map(([area, label]) =>
      [label, result.findings.filter(finding => finding.area === area).map(finding => finding.text)]),
    [gemini ? 'Gemini 優先處理建議（待核對）' : '優先處理事項', result.risks.map(risk => '優先級 ' + aiPriorityText[risk.priority] +
      '｜' + risk.source + '｜' + risk.reason + ' ' + risk.action)],
    [gemini ? 'Gemini 改善建議（待核對）' : '具體改善建議', result.recommendations],
    ['資料不足', result.missingData],
    ['分析限制', result.limitations]
  ];
  for (const [name, items] of sections) {
    const section = element('section', null, 'ai-result-card');
    section.append(element('h4', name));
    if (items.length) {
      const list = element('ul');
      for (const item of items) list.append(element('li', aiCustomerText(item)));
      section.append(list);
    } else {
      section.append(element('p', '此回應未列出項目。', 'muted'));
    }
    aiResults.append(section);
  }
}

async function executeAi(operation) {
  if (!aiCanRun() || aiBusy) return;
  const isQuestion = operation === 'question';
  const status = isQuestion ? aiQuestionStatus : aiStatus;
  const question = isQuestion ? aiQuestion.value.trim() : null;
  if (isQuestion && !question) {
    localStatus(status, '請輸入營運問題。', true);
    return;
  }
  if (isQuestion) {
    aiAnswer.hidden = true;
    aiAnswerMetrics.hidden = true;
  }
  const currentSession = aiSession;
  aiActiveRequest = new AbortController();
  const signal = aiActiveRequest.signal;
  aiShowBusy(true);
  localStatus(status, isQuestion ? '正在等待 AI 回應…' : '正在產生測試分析…');
  try {
    const snapshot = aiIsCockpit ? cockpitHandoff.readSummary() : aiSnapshotProvider.readSummary();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const requestId = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
    const request = { schemaVersion: 1, requestId, operation, question, snapshot };
    let result;
    let mode = 'test';
    let usedFallback = false;
    if (aiIsCockpit) {
      result = await aiGeminiClient.run(request, signal);
      mode = 'gemini-test';
    } else if (aiGeminiClient && !demoStore.scenario()) {
      try {
        result = await aiGeminiClient.run(request);
        mode = 'gemini-test';
      } catch {
        usedFallback = true;
        result = await aiClient.run(request);
      }
    } else {
      result = await aiClient.run(request);
    }
    const gemini = mode === 'gemini-test';
    const fallbackNotice = 'AI 服務暫時無法使用，已改用本機規則式備援。';
    if (currentSession !== aiSession) return;
    if (aiIsCockpit) aiConnection.textContent = 'Gemini 真實模型測試已連線 · 僅使用虛構展示資料。';
    if (isQuestion) {
      const answerLabel = gemini ? 'AI 建議（請核對）' : 'AI 建議（展示資料）';
      aiAnswer.textContent = answerLabel + '｜' + aiCustomerText(result.answer);
      if (gemini) {
        aiAnswerMetrics.textContent = '程式核對資料｜' + result.findings.map(item => aiCustomerText(item.text)).join(' ');
        aiAnswerMetrics.hidden = false;
      }
      aiAnswer.hidden = false;
      const answerStatus = gemini ? '已完成 AI 問答' : '已顯示 AI 示範回應';
      localStatus(status, usedFallback ? answerStatus + '。' + fallbackNotice : answerStatus);
    } else {
      aiLastAnalysis = { requestId, capturedAt: snapshot.capturedAt, updatedAt: snapshot.sourceUpdatedAt, result, mode };
      let saved = true;
      try {
        const { result, ...meta } = aiLastAnalysis;
        if (!gemini && !demoStore.scenario()) localStorage.setItem(aiHistoryKey, JSON.stringify({
          ...meta, response: { schemaVersion: 1, requestId, mode: 'test', result }
        }));
      } catch {
        saved = false;
      }
      refreshAiMetadata();
      localStatus(status, usedFallback ? fallbackNotice : gemini ? '已產生 Gemini 真實模型測試分析。'
        : saved ? '已產生測試分析。' : '分析已產生，此瀏覽器無法保存紀錄。');
    }
  } catch (error) {
    if (currentSession !== aiSession) return;
    if (aiIsCockpit && [401, 403].includes(error?.httpStatus)) {
      document.dispatchEvent(new CustomEvent('hongmao-cockpit-auth-rejected', { detail: error.httpStatus }));
      return;
    }
    const handoffError = aiIsCockpit && error instanceof snapshotHandoff.HandoffError;
    const message = error instanceof AiServiceError || handoffError
      ? error.publicMessage ?? error.message : '無法準備本機營運資料，請檢查展示資料。';
    if (aiIsCockpit && !handoffError) {
      aiConnection.textContent = error?.code === 'DISABLED' ? '服務未啟用' : '分析失敗 · 請查看下方訊息';
    }
    localStatus(status, aiCustomerText(message) + (!isQuestion && aiLastAnalysis ? ' 仍顯示上次成功的紀錄。' : ''), true);
  } finally {
    if (currentSession === aiSession) {
      aiActiveRequest = null;
      aiShowBusy(false);
      if (!isQuestion) aiRetryButton.hidden = false;
    }
  }
}

aiRunButton.addEventListener('click', () => executeAi('analysis'));
aiRetryButton.addEventListener('click', () => executeAi('analysis'));
aiQuestionForm.addEventListener('submit', event => {
  event.preventDefault();
  executeAi('question');
});

window.addEventListener(demoResetEvent, () => {
  aiLastAnalysis = null;
  clearAiSession();
});
