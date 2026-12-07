'use strict';

const smartList = document.querySelector('#smart-task-list');
const smartFilter = document.querySelector('#smart-filter');
const smartFeedback = document.querySelector('#smart-task-feedback');
const smartTaskStates = Object.freeze({ pending: '待處理', working: '處理中', completed: '已完成' });
const smartTaskPriorityLabels = Object.freeze({ critical: '緊急', high: '高優先', normal: '一般' });
const smartActionLabels = Object.freeze({ start: '開始處理', complete: '標記完成', transfer: '轉交店長' });
const smartTaskTime = new Intl.DateTimeFormat('zh-TW', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Taipei'
});
let smartSyncPending = false;
let smartSaving = false;

function currentSmartRole() {
  if (!account) return null;
  return account.canManage && !managerPanel.hidden ? 'manager' : 'staff';
}

function smartTaskButton(row, action, label) {
  const button = element('button', label, 'logout');
  button.type = 'button';
  button.dataset.smartId = row.id;
  button.dataset.smartAction = action;
  button.disabled = smartSaving;
  return button;
}

function renderSmartTaskRows(rows) {
  const role = currentSmartRole();
  if (!role) return;
  const activeButton = document.activeElement?.closest('[data-smart-id]');
  const visible = rows.filter(row => smartTaskVisible(row, role)).sort((a, b) =>
    smartPriorities[a.alert.priority] - smartPriorities[b.alert.priority] || b.createdAt.localeCompare(a.createdAt));
  window.dispatchEvent(new CustomEvent('hongmao-visible-tasks', { detail: { rows: visible, role } }));
  const pending = visible.filter(row => row.status === 'pending').length;
  const working = visible.filter(row => row.status === 'working').length;
  document.querySelector('#smart-open-count').textContent = pending + working;
  document.querySelector('#smart-pending-count').textContent = '待處理 ' + pending;
  document.querySelector('#smart-working-count').textContent = '處理中 ' + working;
  document.querySelector('#smart-completed-count').textContent = '已完成 ' + (visible.length - pending - working);

  const filtered = visible.filter(row => smartFilter.value === 'all' ||
    (smartFilter.value === 'open' ? row.status !== 'completed' : row.status === smartFilter.value));
  document.querySelector('#smart-empty').hidden = Boolean(filtered.length);
  smartList.replaceChildren(...filtered.map(row => {
    const card = element('li', null, 'smart-task-card');
    card.dataset.priority = row.alert.priority;
    card.dataset.smartTask = row.id;
    const heading = element('div', null, 'smart-card-heading');
    heading.append(element('h3', row.alert.title),
      element('span', smartTaskPriorityLabels[row.alert.priority], 'smart-priority'));
    const owner = row.assignedTo === 'manager' ? '店長' : '店員';
    const state = smartTaskStates[row.status];
    const handled = row.handedOffAt ? ' · 已轉交店長' : '';
    const detail = row.resolvedAt ? ' · 資料顯示異常已解除' :
      row.status === 'completed' && !row.manual ? ' · 異常仍存在' : '';
    const meta = element('p', owner + '負責 · ' + state + handled + detail, 'smart-card-meta');
    const time = element('p', '產生於 ' + smartTaskTime.format(new Date(row.createdAt)), 'muted smart-card-time');
    card.append(heading, meta, time,
      element('p', row.alert.reason, 'smart-card-reason'),
      element('p', row.alert.suggestion, 'muted smart-card-suggestion'));
    const actions = smartTaskActions(row, role);
    if (actions.length) {
      const controls = element('div', null, 'smart-card-actions');
      controls.append(smartTaskButton(row, 'open', '前往處理'));
      for (const action of actions) controls.append(smartTaskButton(row, action, smartActionLabels[action]));
      card.append(controls);
    }
    return card;
  }));
  if (activeButton) {
    const replacement = [...smartList.querySelectorAll('[data-smart-id]')].find(button =>
      button.dataset.smartId === activeButton.dataset.smartId && button.dataset.smartAction === activeButton.dataset.smartAction);
    const fallback = [...smartList.querySelectorAll('[data-smart-id]')].find(button =>
      button.dataset.smartId === activeButton.dataset.smartId);
    (replacement || fallback || smartFilter).focus({ preventScroll: true });
  }
}

function refreshSmartTaskCenter(data) {
  const { rows, changed } = reconcileSmartTasks(data);
  renderSmartTaskRows(rows);
  if (!changed || smartSyncPending) return;
  smartSyncPending = true;
  const context = demoStore.scenario();
  demoStore.update(latest => {
    const next = reconcileSmartTasks(latest);
    if (!next.changed) return false;
    latest.smartTasks = next.rows;
  }, { preserveUpdatedAt: true }).catch(error => {
    if (account && context === demoStore.scenario()) localStatus(smartFeedback, demoError(error), true);
  }).finally(() => { smartSyncPending = false; });
}

function clearSmartTaskCenter() {
  smartList.replaceChildren();
  smartFilter.value = 'open';
  for (const id of ['smart-open-count', 'smart-pending-count', 'smart-working-count', 'smart-completed-count']) {
    document.getElementById(id).textContent = '—';
  }
  window.dispatchEvent(new CustomEvent('hongmao-visible-tasks', { detail: { rows: [], role: currentSmartRole() } }));
  document.querySelector('#smart-empty').hidden = false;
  localStatus(smartFeedback, '');
}

function openSmartTask(id) {
  try {
    const role = currentSmartRole();
    const row = reconcileSmartTasks(demoStore.read()).rows.find(item => item.id === id);
    if (!row || !smartTaskActions(row, role).length) throw new Error('此任務已結束或已轉交。');
    if (row.manual) {
      window.dispatchEvent(new CustomEvent('hongmao-open-assistant', { detail: { task: row } }));
      return;
    }
    const name = row.alert.module;
    const module = name === 'maintenance' ? management.service :
      name === 'payroll' ? management.payroll :
      name === 'stock' && role === 'manager' ? management.stock : modules[name];
    openModule(module);
  } catch (error) {
    localStatus(smartFeedback, demoError(error), true);
  }
}

smartFilter.addEventListener('change', () => {
  if (!currentSmartRole()) return;
  try {
    renderSmartTaskRows(reconcileSmartTasks(demoStore.read()).rows);
  } catch (error) {
    localStatus(smartFeedback, demoError(error), true);
  }
});

smartList.addEventListener('click', async event => {
  const button = event.target.closest('[data-smart-id]');
  const role = currentSmartRole();
  if (!button || !role || smartSaving) return;
  const { smartAction: action, smartId: id } = button.dataset;

  if (action === 'open') {
    openSmartTask(id);
    return;
  }

  smartSaving = true;
  const context = demoStore.scenario();
  try {
    await demoStore.update(data => {
      if (role !== currentSmartRole()) throw new Error('展示身分已切換。');
      updateSmartTask(data, id, action, role);
    }, { preserveUpdatedAt: true });
    if (account && context === demoStore.scenario()) localStatus(smartFeedback, '已' + smartActionLabels[action] + '。');
  } catch (error) {
    if (account && context === demoStore.scenario()) localStatus(smartFeedback, demoError(error), true);
  } finally {
    smartSaving = false;
    if (account) refreshDemo();
  }
});
