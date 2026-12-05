'use strict';

const cockpitHandoff = (() => {
  const select = document.querySelector('#handoff-select');
  const input = document.querySelector('#handoff-file');
  const accept = document.querySelector('#handoff-accept');
  const reset = document.querySelector('#handoff-reset');
  const preview = document.querySelector('#handoff-preview');
  const mode = document.querySelector('#handoff-mode');
  const status = document.querySelector('#handoff-status');
  const pendingLabel = '已收到營運資料，等待確認';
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
    select.disabled = false;
    mode.hidden = false;
    mode.textContent = localLabel;
    preview.hidden = accept.hidden = reset.hidden = true;
    accept.disabled = false;
    document.querySelector('#handoff-metadata').replaceChildren();
    document.querySelector('#handoff-summary').textContent = '';
    localStatus(status, '');
  }

  function markExpired() {
    state = 'expired';
    mode.textContent = '營運資料已過期，分析已暫停。';
    accept.disabled = true;
    localStatus(status, '營運資料已超過 30 分鐘，請重新傳送或改用駕駛艙展示資料。', true);
    refreshAiMetadata();
    aiShowBusy(aiBusy);
  }

  function renderFile(method) {
    const { snapshot } = file;
    const fields = [
      ['交接方式', method],
      ['資料來源', snapshotHandoff.sourceLabel(file)],
      ['展示情境', snapshotHandoff.scenarioLabel(file)],
      ['資料整理時間（台北）', aiFormatTime(snapshot.capturedAt)],
      ['資料有效期限（台北）', aiFormatTime(new Date(snapshotHandoff.expiresAt(file)).toISOString())],
      ['營運資料版本', '第 ' + file.schemaVersion + ' 版'],
      ['展示營業日', snapshot.displayDate]
    ];
    document.querySelector('#handoff-metadata').replaceChildren(...fields.map(([label, value]) => {
      const entry = element('div');
      entry.append(element('dt', label), element('dd', value));
      return entry;
    }));
    document.querySelector('#handoff-summary').textContent =
      '營運資料摘要｜已取貨營收 ' + money(snapshot.sales.revenue) + '｜訂單 ' + snapshot.sales.orderCount +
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
    mode.textContent = pendingLabel;
    reset.hidden = false;
    resetAiResults();
    renderFile(method);
    refreshAiMetadata();
    localStatus(status, '請主持人核對資料來源與營運資料摘要，再採用。');
    accept.focus();
  }

  select.addEventListener('click', () => input.click());

  input.addEventListener('change', async () => {
    const selected = input.files[0];
    if (!selected || state === 'loading') return;
    clear();
    const reading = revision;
    state = 'loading';
    mode.hidden = true;
    select.disabled = true;
    reset.hidden = false;
    localStatus(status, '正在載入營運資料，請稍候……');
    resetAiResults();
    refreshAiMetadata();
    try {
      if (selected.size > snapshotHandoff.maxBytes) throw new snapshotHandoff.HandoffError('size');
      const bytes = await selected.arrayBuffer();
      if (reading !== revision) return;
      stage(snapshotHandoff.decode(bytes), '手動載入');
    } catch (error) {
      if (reading !== revision) return;
      state = 'failed';
      select.disabled = false;
      localStatus(status, error instanceof snapshotHandoff.HandoffError ? (error.publicMessage ?? error.message) : '無法讀取這個檔案，請重新選取。', true);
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
    mode.textContent = '目前使用的營運資料';
    localStatus(status, '已採用營運資料。你可以另行送出分析或問答。');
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
      if (state === 'expired') return '營運資料已過期';
      if (state === 'pending') return pendingLabel;
      if (state === 'loading' || state === 'failed') return '—';
      return '已接收營運資料｜' + snapshotHandoff.sourceLabel(file);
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
