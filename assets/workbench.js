'use strict';

{
  const sidebar = document.querySelector('#workspace-nav');
  const operationBody = document.querySelector('#workbench-operation-body');
  const operationStatus = document.querySelector('#workbench-operation-status');
  const sections = [...document.querySelectorAll('#overview > section, #staff-panel > section, #manager-panel > section')];
  const operations = {
    schedule: ['人力與排班', 'payroll'], salary: ['薪資總覽', 'salary'],
    inventory: ['庫存與補貨', 'managerStock'], customers: ['顧客管理', 'customers'],
    'personal-pay': ['個人薪資明細', 'personalSalary'],
    leave: ['休假申請', 'leave'], handover: ['交班紀錄', 'handover']
  };
  const managerRoutes = ['manager-trend', 'manager-tools', 'manager-partners', 'schedule', 'salary', 'inventory', 'customers'];
  const staffRoutes = ['staff-tasks', 'staff-tools', 'staff-partners', 'personal-pay', 'leave', 'handover'];
  const sharedRoutes = ['overview', 'smart-tasks', 'scenarios', 'partners'];
  const legacyAiRoutes = new Set(['ai', 'manager-analysis']);
  let operationKey;
  let redraw;
  let taskFilter = 'open';
  let taskSnapshot;

  const menu = [
    ['overview', '總覽'], ['smart-tasks', '任務中心'], ['staff-tools', '日常作業'],
    ['schedule', '人力與排班'], ['inventory', '庫存與補貨'], ['salary', '薪資總覽'],
    ['customers', '顧客管理'], ['manager-tools', '其他管理功能'],
    ['service', '售後服務', 'modal'], ['bookings', '顧客預約', 'modal'],
    ['reminders', '預約提醒', 'modal'], ['scenarios', '展覽專區'], ['partners', '組員系統']
  ];
  sidebar.replaceChildren(...menu.map(([id, label, kind]) => {
    const link = element('a', label);
    link.href = '#' + id;
    link.dataset.route = id;
    if (kind) link.dataset.kind = kind;
    return link;
  }));

  function route() {
    const requested = location.hash.slice(1);
    if (sharedRoutes.includes(requested) || staffRoutes.includes(requested) ||
        account.canManage && managerRoutes.includes(requested)) return requested;
    return 'overview';
  }

  function renderRoute() {
    const requested = location.hash.slice(1);
    const active = route();
    if (requested && active !== requested) {
      history.replaceState(null, '', location.pathname + location.search + '#' + active);
      if (legacyAiRoutes.has(requested)) document.querySelector('#v3-assistant-launch').dataset.autoOpen = 'true';
    }

    for (const link of sidebar.children) {
      link.hidden = managerRoutes.includes(link.dataset.route) && !account.canManage;
      const selected = link.dataset.route === active || active === 'staff-tasks' && link.dataset.route === 'overview' ||
        active === 'manager-trend' && link.dataset.route === 'overview';
      if (selected) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }

    const overview = active === 'overview' || active === 'staff-tasks' || active === 'manager-trend';
    const heading = operations[active]?.[0] ?? sidebar.querySelector('[aria-current="page"]')?.textContent;
    viewTitle.textContent = overview ? views[account.id].title : heading ?? '門市工作台';
    viewDescription.textContent = overview ? views[account.id].description : '';
    const visible = overview
      ? account.canManage
        ? ['workbench-home', 'workbench-task-summary', 'workbench-ai-log', 'manager-trend-panel']
        : ['workbench-personal', 'workbench-task-summary']
      : active === 'scenarios' ? ['workbench-scenarios', 'scenario-panel']
      : active === 'partners' ? [account.canManage ? 'manager-partners' : 'staff-partners']
      : Object.hasOwn(operations, active) ? ['workbench-operation'] : [active];

    for (const section of sections) {
      section.classList.toggle('workstation-hidden', !visible.includes(section.id || section.getAttribute('aria-labelledby')));
    }
    document.querySelector('#workbench-home').hidden = false;
    document.querySelector('#workbench-scenarios').hidden = false;
    document.querySelector('#workbench-operation').hidden = false;

    const nextKey = account.id + ':' + active;
    if (operationKey !== nextKey) {
      operationKey = nextKey;
      redraw = null;
      operationBody.replaceChildren();
      localStatus(operationStatus, '');
      if (Object.hasOwn(operations, active)) {
        const [title, type] = operations[active];
        document.querySelector('#workbench-operation-title').textContent = title;
        redraw = buildOperations(operationBody, type, account, operationStatus);
      }
    }
  }

  function renderSummary({ data, updatedAt } = {}) {
    const today = data && demoWeek.at(-1);
    const metrics = {
      revenue: today && money(today.revenue),
      orders: today && today.orders + ' 筆',
      stock: today && today.stock + ' 項',
      staffing: data && demoStaffing(data).filter(slot => slot.gap).length + ' 段',
      equipment: data && data.repairs.filter(row => ['待處理', '處理中'].includes(row.booking_status)).length + ' 件'
    };
    for (const [metric, value] of Object.entries(metrics)) {
      document.querySelector('#workbench-' + metric).textContent = value ?? '尚無資料';
    }
    document.querySelector('#workbench-updated').textContent = updatedAt
      ? '資料更新 ' + smartTaskTime.format(new Date(updatedAt)) : '展示日 12/04';
    const shift = data?.shifts.find(row => row.date === demoDate && row.employeeId === 'staff');
    const shiftFields = {
      shift: shift ? shift.start + '–' + shift.end : '未排班',
      'shift-type': shift ? '門市值班' : '—',
      'shift-status': shift ? shift.absent ? '缺勤' : '已排班' : '未排班'
    };
    for (const [id, value] of Object.entries(shiftFields)) {
      document.querySelector('#v3-' + id).textContent = data ? value : '尚無資料';
    }
    const decisions = document.querySelector('#v3-manager-decisions');
    const pendingRequests = document.querySelector('#v3-pending-requests');
    decisions.hidden = !account.canManage;
    pendingRequests.replaceChildren();
    if (account.canManage && data) {
      for (const request of (data.replenishments ?? []).filter(row => row.state === '待處理').slice(0, 3)) {
        const item = element('li', '補貨申請｜' + named(data, 'products', request.productId) + ' · ' + request.quantity);
        const link = element('a', '前往庫存與補貨', 'ai-brief-link');
        link.href = '#inventory';
        item.append(element('br'), link);
        pendingRequests.append(item);
      }
      for (const request of (data.v3Leave ?? []).slice(0, 3)) {
        pendingRequests.append(element('li', '待確認休假｜' + request.date + ' · ' + request.note));
      }
      if (!pendingRequests.children.length) pendingRequests.append(element('li', '目前沒有待確認的展示申請。', 'muted'));
    }
    document.querySelector('#workbench-free').hidden = !demoStore.scenario();
    redraw?.();
  }

  function renderTasks(snapshot) {
    if (taskSnapshot?.role !== snapshot.role) taskFilter = 'open';
    taskSnapshot = snapshot;
    const { rows, role } = snapshot;
    const reminders = rows.filter(row => row.status !== 'completed');
    const groups = [
      ['open', '全部未完成', reminders],
      ['automatic', '已自動處理', rows.filter(row => row.status === 'completed' && row.resolvedAutomatically)],
      ['working', '正在處理', rows.filter(row => row.status === 'working')],
      ['pending', '待處理事項', rows.filter(row => row.status === 'pending')],
      ['completed', '已完成', rows.filter(row => row.status === 'completed' && !row.resolvedAutomatically)]
    ];
    const count = document.querySelector('#v3-task-counts');
    const activeFilter = count.contains(document.activeElement) ? document.activeElement.dataset.filter : null;
    count.replaceChildren(...groups.map(([filter, label, tasks]) => {
      const button = element('button', label + ' ' + tasks.length, 'logout');
      button.type = 'button';
      button.dataset.filter = filter;
      button.setAttribute('aria-pressed', String(taskFilter === filter));
      button.addEventListener('click', () => {
        taskFilter = filter;
        renderTasks(snapshot);
      });
      return button;
    }));
    if (activeFilter) count.querySelector('[data-filter="' + activeFilter + '"]')?.focus({ preventScroll: true });
    document.querySelector('#v3-reminder').textContent = reminders.at(0)?.alert.title ?? '目前無待處理提醒';
    const selected = groups.find(([filter]) => filter === taskFilter)[2];
    const list = document.querySelector('#v3-task-preview');
    const focusedTask = list.contains(document.activeElement) ? document.activeElement.dataset.previewTask : null;
    list.replaceChildren(...selected.slice(0, 3).map(row => {
      const card = element('li', null, 'smart-task-card');
      card.dataset.priority = row.alert.priority;
      const title = element('h3', row.alert.title);
      const priority = element('span', smartTaskPriorityLabels[row.alert.priority], 'smart-priority');
      const heading = element('div', null, 'smart-card-heading');
      heading.append(title, priority);
      const state = row.status === 'completed' ? row.resolvedAutomatically ? '已自動處理' : '已完成' :
        row.status === 'working' ? '正在處理' : row.assignedTo === 'manager' ? '等待店長處理' : '需要現場協助';
      const action = element('button', smartTaskActions(row, role).length ? '前往處理' : '查看進度', 'logout');
      action.type = 'button';
      action.dataset.previewTask = row.id;
      action.addEventListener('click', () => {
        if (smartTaskActions(row, role).length) openSmartTask(row.id);
        else location.hash = 'smart-tasks';
      });
      card.append(heading, element('p', state, 'smart-card-meta'), element('p', row.alert.reason, 'smart-card-reason'), action);
      return card;
    }));
    if (!selected.length) list.append(element('li', '目前沒有符合此狀態的任務。', 'muted'));
    if (focusedTask) {
      [...list.querySelectorAll('button')].find(button => button.dataset.previewTask === focusedTask)?.focus({ preventScroll: true });
    }
  }

  function openWorkModule(name) {
    if (name === 'reminders') openModule({ title: '顧客預約提醒展示', reminders: true });
    else if (Object.hasOwn(modules, name)) openModule(modules[name]);
  }

  sidebar.addEventListener('click', event => {
    const link = event.target.closest('[data-route]');
    if (!link || link.hidden) return;
    closeMobileNav();
    if (link.dataset.kind !== 'modal') return;
    event.preventDefault();
    if (navToggle.offsetWidth) navToggle.focus();
    openWorkModule(link.dataset.route);
  });
  document.querySelector('#workbench-personal').addEventListener('click', event => {
    const name = event.target.closest('[data-workbench-dialog]')?.dataset.workbenchDialog;
    if (name) openWorkModule(name);
  });

  window.addEventListener('hashchange', () => {
    renderRoute();
    const focus = Object.hasOwn(operations, route())
      ? document.querySelector('#workbench-operation-title') : viewTitle;
    focus.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    const launch = document.querySelector('#v3-assistant-launch');
    if (launch.dataset.autoOpen) launch.click();
  });
  window.addEventListener('hongmao-view-change', renderRoute);
  window.addEventListener('hongmao-workbench-refresh', event => renderSummary(event.detail));
  window.addEventListener('hongmao-visible-tasks', event => renderTasks(event.detail));

  for (const button of document.querySelectorAll('[data-snapshot-export]')) {
    button.addEventListener('click', () => {
      const scenario = demoStore.scenario()?.id ?? null;
      const scenarioDownload = button.dataset.snapshotExport === 'scenario';
      if (scenarioDownload ? !scenario : !account.canManage) return;
      const status = button.parentElement.querySelector('[data-snapshot-export-status]');
      try {
        const bytes = snapshotHandoff.encode(aiSnapshotProvider.readSummary(), account.id, scenario);
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/json' }));
        const link = element('a');
        link.href = url;
        link.download = '烘貓咖啡-營運資料-' + (scenario ?? 'free') + '.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        localStatus(status, '已下載展示營運資料。');
      } catch (error) {
        localStatus(status, error instanceof snapshotHandoff.HandoffError ? error.publicMessage :
          '無法準備展示營運資料。', true);
      }
    });
  }

  const choices = document.querySelector('#workbench-scenario-list');
  for (const [id, scenario] of Object.entries(demoScenarios)) {
    const card = element('li');
    const choose = element('button', '開始情境', 'logout');
    choose.type = 'button';
    choose.dataset.workbenchScenario = id;
    choose.setAttribute('aria-label', '開始情境：' + scenario.title);
    card.append(element('h3', scenario.title), element('p', scenario.context), choose);
    choices.append(card);
  }
  choices.addEventListener('click', event => {
    const choice = event.target.closest('[data-workbench-scenario]');
    if (!choice) return;
    if (!enterScenarioRoute(choice.dataset.workbenchScenario)) {
      localStatus(dataStatus, '無法啟動情境，請確認瀏覽器允許本機展示資料。', true);
      return;
    }
    const query = new URLSearchParams({ experience: account.id, scenario: choice.dataset.workbenchScenario });
    history.replaceState(null, '', location.pathname + '?' + query + '#scenarios');
    window.dispatchEvent(new Event(demoResetEvent));
    renderRoute();
    refreshDemo();
    scenarioPanel.scrollIntoView({ block: 'start' });
  });
  document.querySelector('#workbench-free').addEventListener('click', () => {
    try {
      demoStore.exitScenario();
      history.replaceState(null, '', location.pathname + '?experience=' + account.id + '#scenarios');
      refreshDemo();
    } catch (error) {
      localStatus(dataStatus, demoError(error), true);
    }
  });
  renderRoute();
  refreshDemo();
}
