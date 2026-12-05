'use strict';

const snapshotHandoff = (() => {
  const format = 'hongmao-exhibition-snapshot';
  const dataVersion = 'v2-demo-data-v1';
  const maxBytes = 32 * 1024;
  const lifetime = 30 * 60 * 1000;
  const clockSkew = 60 * 1000;
  const views = { staff: '店員工作台', manager: '店長管理中心' };
  const scenarios = {
    staffing: '尖峰時段突然缺少兩名員工',
    inventory: '商品庫存不足及補貨申請',
    backlog: '訂單、顧客留言及預約待辦累積',
    decision: '店長綜合營運分析與決策建議'
  };
  const errorText = {
    size: '檔案超過 32 KiB 上限，請從展示站重新下載。',
    json: '無法讀取檔案，請選擇從展示站下載的原始營運資料檔。',
    schema: '檔案格式不符，請從展示站重新下載營運資料。',
    expired: '營運資料已超過 30 分鐘，請重新傳送或下載。',
    future: '資料整理時間晚於目前時間，請確認裝置時間後重新傳送或下載。',
    read: '無法讀取這個檔案，請重新選取。'
  };
  class HandoffError extends Error {
    constructor(code) {
      super(errorText[code]);
      if (code === 'size') this.publicMessage = '檔案太大，請重新下載營運資料後再試一次。';
    }
  }
  const exact = (value, keys) => value !== null && typeof value === 'object' &&
    !Array.isArray(value) && Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key));
  const expiresAt = file => Date.parse(file.snapshot.capturedAt) + lifetime;

  function checkFreshness(file, now = Date.now()) {
    if (Date.parse(file.snapshot.capturedAt) > now + clockSkew) throw new HandoffError('future');
    if (now >= expiresAt(file)) throw new HandoffError('expired');
  }

  function validate(file, now) {
    if (!exact(file, ['format', 'schemaVersion', 'dataVersion', 'source', 'snapshot']) ||
        file.format !== format || file.schemaVersion !== 1 || file.dataVersion !== dataVersion ||
        !exact(file.source, ['view', 'scenario']) ||
        typeof file.source.view !== 'string' || !Object.hasOwn(views, file.source.view) ||
        !(file.source.scenario === null || (typeof file.source.scenario === 'string' && Object.hasOwn(scenarios, file.source.scenario))) ||
        exhibitionRequestValidationIssue({
          schemaVersion: 1, requestId: '1'.repeat(32), operation: 'analysis', question: null, snapshot: file.snapshot
        }, true)) throw new HandoffError('schema');
    checkFreshness(file, now);
    return file;
  }

  function encode(snapshot, view, scenario, now) {
    const file = validate({ format, schemaVersion: 1, dataVersion, source: { view, scenario }, snapshot }, now);
    const bytes = new TextEncoder().encode(JSON.stringify(file, null, 2) + '\n');
    if (bytes.byteLength > maxBytes) throw new HandoffError('size');
    return bytes;
  }

  function decode(bytes, now) {
    if (bytes.byteLength > maxBytes) throw new HandoffError('size');
    let file;
    try {
      file = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      throw new HandoffError('json');
    }
    return validate(file, now);
  }

  return {
    maxBytes, encode, decode, expiresAt, checkFreshness, HandoffError,
    sourceLabel: file => views[file.source.view],
    scenarioLabel: file => scenarios[file.source.scenario] ?? '自由體驗'
  };
})();
