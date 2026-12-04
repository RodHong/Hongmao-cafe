'use strict';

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
const aiHistoryTime = document.querySelector('#ai-history-time');
let aiClient = createAiClient({ transport: aiTestTransport });
let aiBusy = false;
let aiSession = 0;
let aiLastAnalysis = readAiHistory();

for (const question of aiPrompts) {
  const button = element('button', question, 'logout');
  button.type = 'button';
  button.addEventListener('click', () => {
    if (!account?.canManage || managerPanel.hidden) return;
    aiQuestion.value = question;
    aiQuestionForm.requestSubmit();
  });
  aiPromptList.append(button);
}

function readAiHistory() {
  try {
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
  for (const control of [aiRunButton, aiRetryButton, aiAskButton, ...aiPromptList.children]) {
    control.disabled = value;
  }
}

function clearAiSession() {
  aiSession++;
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
    const snapshot = aiSnapshotProvider.readSummary();
    document.querySelector('#ai-source').textContent = '本機展示資料 · 可用';
    document.querySelector('#ai-date').textContent = snapshot.displayDate;
    document.querySelector('#ai-updated').textContent = aiFormatTime(snapshot.sourceUpdatedAt);
    sourceList.replaceChildren(...Object.values(aiSources).map(source =>
      element('li', source.label + ' · ' + (source.state === 'available' ? '可用' : '缺少資料'))));
    renderAiHistory(snapshot.sourceUpdatedAt);
  } catch {
    document.querySelector('#ai-source').textContent = '本機展示資料 · 讀取失敗';
    document.querySelector('#ai-date').textContent = '—';
    document.querySelector('#ai-updated').textContent = '缺少資料';
    sourceList.replaceChildren(element('li', '本機資料不可用，請檢查展示資料。'));
    renderAiHistory(null, false);
  }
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
  aiHistoryTime.textContent = '測試回應 ' + aiFormatTime(result.generatedAt) +
    '（台北） · 快照擷取 ' + aiFormatTime(capturedAt) + freshness;
  const sections = [
    ['營運摘要', [result.summary]],
    ...Object.entries(aiSectionNames).map(([area, label]) =>
      [label, result.findings.filter(finding => finding.area === area).map(finding => finding.text)]),
    ['優先處理事項', result.risks.map(risk => '優先級 ' + aiPriorityText[risk.priority] +
      '｜' + risk.source + '｜' + risk.reason + ' ' + risk.action)],
    ['具體改善建議', result.recommendations],
    ['資料不足', result.missingData],
    ['分析限制', result.limitations]
  ];
  for (const [name, items] of sections) {
    const section = element('section', null, 'ai-result-card');
    section.append(element('h4', name));
    if (items.length) {
      const list = element('ul');
      for (const item of items) list.append(element('li', item));
      section.append(list);
    } else {
      section.append(element('p', '此回應未列出項目。', 'muted'));
    }
    aiResults.append(section);
  }
}

async function executeAi(operation) {
  if (!account?.canManage || managerPanel.hidden || aiBusy) return;
  const isQuestion = operation === 'question';
  const status = isQuestion ? aiQuestionStatus : aiStatus;
  const question = isQuestion ? aiQuestion.value.trim() : null;
  if (isQuestion && !question) {
    localStatus(status, '請輸入營運問題。', true);
    return;
  }
  if (isQuestion) aiAnswer.hidden = true;
  const currentSession = aiSession;
  aiShowBusy(true);
  localStatus(status, isQuestion ? '正在取得測試問答…' : '正在產生測試分析…');
  try {
    const snapshot = aiSnapshotProvider.readSummary();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const requestId = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
    const result = await aiClient.run({ schemaVersion: 1, requestId, operation, question, snapshot });
    if (currentSession !== aiSession) return;
    if (isQuestion) {
      aiAnswer.textContent = result.answer;
      aiAnswer.hidden = false;
      localStatus(status, '已顯示規則式測試回應。');
    } else {
      aiLastAnalysis = { requestId, capturedAt: snapshot.capturedAt, updatedAt: snapshot.sourceUpdatedAt, result };
      let saved = true;
      try {
        const { result, ...meta } = aiLastAnalysis;
        localStorage.setItem(aiHistoryKey, JSON.stringify({
          ...meta, response: { schemaVersion: 1, requestId, mode: 'test', result }
        }));
      } catch {
        saved = false;
      }
      refreshAiMetadata();
      localStatus(status, saved ? '已產生測試分析。' : '分析已產生，此瀏覽器無法保存紀錄。');
    }
  } catch (error) {
    if (currentSession !== aiSession) return;
    const message = error instanceof AiServiceError ? error.message : '無法產生本機快照，請檢查展示資料。';
    localStatus(status, message + (!isQuestion && aiLastAnalysis ? ' 仍顯示上次成功的紀錄。' : ''), true);
  } finally {
    if (currentSession === aiSession) {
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
