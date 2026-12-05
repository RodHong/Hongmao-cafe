'use strict';

const cockpitHandoff = (() => {
  const select = document.querySelector('#handoff-select');
  const input = document.querySelector('#handoff-file');
  const accept = document.querySelector('#handoff-accept');
  const reset = document.querySelector('#handoff-reset');
  const preview = document.querySelector('#handoff-preview');
  const mode = document.querySelector('#handoff-mode');
  const status = document.querySelector('#handoff-status');
  const localLabel = '目前使用駕駛艙本機展示資料。';
  let file = null;
  let state = 'local';
  let revision = 0;
  let timer;

  function clear() {
    revision++;
    clearTimeout(timer);
    file = null;
    state = 'local';
    input.value = '';
    mode.textContent = localLabel;
    preview.hidden = accept.hidden = reset.hidden = true;
    accept.disabled = false;
    document.querySelector('#handoff-metadata').replaceChildren();
    document.querySelector('#handoff-summary').textContent = '';
    localStatus(status, '');
  }

  function markExpired() {
    state = 'expired';
    mode.textContent = '匯入快照已過期，分析已暫停。';
    accept.disabled = true;
    localStatus(status, '快照已超過 30 分鐘，請重新匯出或改用駕駛艙資料。', true);
    refreshAiMetadata();
    aiShowBusy(aiBusy);
  }

  function renderFile(method) {
    const { snapshot } = file;
    const fields = [
      ['交接方式', method],
      ['快照來源（展示標示）', snapshotHandoff.sourceLabel(file)],
      ['展示情境', snapshotHandoff.scenarioLabel(file)],
      ['擷取時間（台北）', aiFormatTime(snapshot.capturedAt)],
      ['到期時間（台北）', aiFormatTime(new Date(snapshotHandoff.expiresAt(file)).toISOString())],
      ['資料版本', file.dataVersion + ' · Schema v' + file.schemaVersion],
      ['展示營業日', snapshot.displayDate]
    ];
    document.querySelector('#handoff-metadata').replaceChildren(...fields.map(([label, value]) => {
      const entry = element('div');
      entry.append(element('dt', label), element('dd', value));
      return entry;
    }));
    document.querySelector('#handoff-summary').textContent =
      '已取貨營收 ' + money(snapshot.sales.revenue) + '｜訂單 ' + snapshot.sales.orderCount +
      ' 筆（已取貨 ' + snapshot.sales.pickedUpCount + ' 筆）｜待處理留言 ' + snapshot.customerService.pendingMessages +
      ' 筆｜庫存異常 ' + snapshot.inventory.alertCount + ' 項｜缺勤 ' + snapshot.workforce.absentCount +
      ' 人｜尖峰人力不足 ' + snapshot.workforce.slots.filter(slot => slot.gap > 0).length + ' 個時段';
    document.querySelector('#handoff-replenishments').hidden = !snapshot.inventory.replenishments.length;
    preview.hidden = accept.hidden = false;
    timer = setTimeout(markExpired, snapshotHandoff.expiresAt(file) - Date.now());
  }

  function stage(nextFile, method) {
    clear();
    file = nextFile;
    state = 'pending';
    mode.textContent = '等待核對匯入快照，分析已暫停。';
    reset.hidden = false;
    resetAiResults();
    renderFile(method);
    refreshAiMetadata();
    localStatus(status, '請主持人核對來源及摘要，再採用快照。');
    accept.focus();
  }

  select.addEventListener('click', () => input.click());

  input.addEventListener('change', async () => {
    const selected = input.files[0];
    if (!selected) return;
    clear();
    const reading = revision;
    state = 'pending';
    mode.textContent = '等待核對匯入快照，分析已暫停。';
    reset.hidden = false;
    localStatus(status, '正在讀取展示快照…');
    resetAiResults();
    refreshAiMetadata();
    try {
      if (selected.size > snapshotHandoff.maxBytes) throw new snapshotHandoff.HandoffError('size');
      const bytes = await selected.arrayBuffer();
      if (reading !== revision) return;
      stage(snapshotHandoff.decode(bytes), '手動 JSON');
    } catch (error) {
      if (reading !== revision) return;
      mode.textContent = '匯入未完成，分析已暫停。';
      localStatus(status, error instanceof snapshotHandoff.HandoffError ? error.message : '無法讀取這個檔案，請重新選取。', true);
    }
  });

  accept.addEventListener('click', () => {
    if (!file || state !== 'pending') return;
    try {
      snapshotHandoff.checkFreshness(file);
    } catch {
      markExpired();
      return;
    }
    state = 'imported';
    accept.hidden = true;
    mode.textContent = '目前使用已採用的匯入快照。';
    localStatus(status, '已採用。請另行按下分析或問答，才會送出 Gemini 請求。');
    refreshAiMetadata();
    aiShowBusy(aiBusy);
    aiRunButton.focus();
  });

  reset.addEventListener('click', () => {
    clear();
    resetAiResults();
    refreshAiMetadata();
    select.focus();
  });

  return {
    clear,
    stage,
    get canRun() { return state === 'local' || state === 'imported'; },
    get source() {
      if (state === 'local') return '駕駛艙本機展示資料';
      if (state === 'expired') return '匯入快照 · 已過期';
      if (state === 'pending') return '匯入快照 · 待確認';
      return '匯入快照 · ' + snapshotHandoff.sourceLabel(file);
    },
    preview: () => file?.snapshot,
    readSummary() {
      if (state === 'local') return aiSnapshotProvider.readSummary();
      try {
        snapshotHandoff.checkFreshness(file);
      } catch (error) {
        markExpired();
        throw error;
      }
      return file.snapshot;
    }
  };
})();
