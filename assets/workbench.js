'use strict';

const workbenchEnabled = document.documentElement.dataset.workbench === 'spa';
const workbenchDrawer = document.querySelector('#workbench-drawer');
const workbenchCockpit = document.querySelector('#workbench-cockpit');
const workbenchDrawerStatus = document.querySelector('#workbench-drawer-status');
const workbenchCockpitUrl = snapshotChannel.cockpit + '/';

function openWorkbenchDrawer() {
  if (!workbenchEnabled || !account || (!account.canManage && !demoStore.scenario())) return null;
  const alerts = reconcileSmartTasks(demoStore.read()).rows.filter(row =>
    smartTaskVisible(row, currentSmartRole()) && row.status !== 'completed' && row.alert.priority !== 'normal');
  alerts.sort((a, b) => smartPriorities[a.alert.priority] - smartPriorities[b.alert.priority]);
  document.querySelector('#workbench-drawer-alert-count').textContent = alerts.length + ' 筆';
  document.querySelector('#workbench-drawer-alerts').replaceChildren(...alerts.slice(0, 5)
    .map(row => element('li', row.alert.title + '｜' + row.alert.reason)));
  if (!workbenchDrawer.open) workbenchDrawer.showModal();
  if (location.origin !== snapshotChannel.exhibition) {
    localStatus(workbenchDrawerStatus, '側欄僅支援核定展示網址。可獨立開啟駕駛艙並手動匯入 JSON。', true);
    return null;
  }
  if (!workbenchCockpit.hasAttribute('src')) workbenchCockpit.src = workbenchCockpitUrl;
  return workbenchCockpit.contentWindow;
}

if (workbenchEnabled) {
  const sidebar = document.querySelector('#workspace-nav');
  const home = document.querySelector('#workbench-home');
  const scenarios = document.querySelector('#workbench-scenarios');
  const operation = document.querySelector('#workbench-operation');
  const operationBody = document.querySelector('#workbench-operation-body');
  const workbenchSections = [...document.querySelectorAll('#overview > section, #staff-panel > section, #manager-panel > section')];
  const localWorkspaces = {
    schedule: ['人力與排班', 'payroll'], salary: ['薪資明細', 'salary'],
    inventory: ['庫存與補貨', 'managerStock'], customers: ['完整顧客管理', 'customers']
  };
  const managerRoutes = ['manager-trend', 'manager-analysis', 'manager-tools', 'manager-partners', ...Object.keys(localWorkspaces)];
  const staffRoutes = ['staff-tasks', 'staff-tools', 'staff-partners'];
  const sharedRoutes = ['overview', 'smart-tasks', 'scenarios', 'partners'];
  let currentOperation;
  let refreshOperation;

  function go(route) {
    if (location.hash === '#' + route) renderRoute();
    else location.hash = route;
  }

  function navigateRoute() {
    const route = location.hash.slice(1) || 'overview';
    if (!account || (!sharedRoutes.includes(route) && !staffRoutes.includes(route) && !managerRoutes.includes(route)) ||
        (managerRoutes.includes(route) && !account.canManage)) return 'overview';
    return route;
  }

  function navigation(route) {
    const entries = [
      ['overview', '營運總覽'], ['staff-tasks', '店員工作台'],
      ['manager-trend', '店長管理中心', 'manager'], ['smart-tasks', '智慧任務中心'],
      ['staff-tools', '日常作業'], ['schedule', '人力與排班', 'manager'], ['shift', '個人班表', 'modal'],
      ['inventory', '庫存與補貨', 'manager'], ['stock', '庫存查詢', 'modal'],
      ['salary', '薪資明細', 'manager'], ['customers', '顧客管理', 'manager'],
      ['service', '售後服務', 'modal'], ['bookings', '顧客預約', 'modal'],
      ['reminders', '預約提醒', 'modal'], ['ai', 'AI 智慧助理', 'drawer'],
      ['scenarios', '企業情境體驗'], ['partners', '組員開發系統'],
      ['manager-analysis', '本機規則式分析', 'manager']
    ];
    // Build once to keep keyboard focus stable when a route or dataset changes.
    if (!sidebar.dataset.workbenchNav) {
      sidebar.replaceChildren(...entries.map(([id, label, kind]) => {
        const link = element('a', label);
        link.href = '#' + id;
        link.dataset.route = id;
        if (kind) link.dataset.kind = kind;
        return link;
      }));
      sidebar.dataset.workbenchNav = 'true';
    }
    for (const link of sidebar.children) {
      link.hidden = (link.dataset.kind === 'manager' && !account.canManage) ||
        (link.dataset.kind === 'drawer' && !account.canManage && !demoStore.scenario());
      if (link.dataset.route === route) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  function renderTotals() {
    if (!account) return;
    const today = demoWeek.at(-1);
    document.querySelector('#workbench-revenue-row').hidden = !account.canManage;
    document.querySelector('#workbench-revenue').textContent = account.canManage && today ? money(today.revenue) : '—';
    document.querySelector('#workbench-orders').textContent = today ? today.orders + ' 筆' : '—';
    document.querySelector('#workbench-stock').textContent = today ? today.stock + ' 項' : '—';
    document.querySelector('#workbench-tasks').textContent = document.querySelector('#smart-open-count').textContent + ' 筆';
    document.querySelector('#workbench-free').hidden = !demoStore.scenario();
    document.querySelector('#logout').textContent = demoStore.scenario() ? '結束情境' : '結束體驗';
    refreshOperation?.();
  }

  function renderRoute() {
    if (!account) return;
    const route = navigateRoute();
    if (location.hash && route !== location.hash.slice(1)) history.replaceState(null, '', location.pathname + location.search + '#' + route);
    if (managerRoutes.includes(route) && managerPanel.hidden) {
      showView('manager');
      return;
    }
    if (staffRoutes.includes(route) && staffPanel.hidden) {
      showView('staff');
      return;
    }
    navigation(route);
    viewTitle.textContent = route === 'overview' ? '企業營運工作台'
      : localWorkspaces[route]?.[0] ?? sidebar.querySelector('[aria-current="page"]')?.textContent ??
        (managerPanel.hidden ? '店員工作台' : '店長管理中心');
    viewDescription.textContent = route === 'overview' ? '掌握今日營運，從同一頁進入日常作業或企業情境。' : '';
    const visible = route === 'overview'
      ? ['workbench-home', 'workbench-scenarios', 'scenario-panel', 'staff-tasks', 'kpi-title', 'manager-trend']
      : route === 'scenarios' ? ['workbench-scenarios', 'scenario-panel']
      : route === 'partners' ? [managerPanel.hidden ? 'staff-partners' : 'manager-partners']
      : route === 'manager-trend' ? ['kpi-title', 'manager-trend', 'manager-brief', 'manager-tools']
      : Object.hasOwn(localWorkspaces, route) ? ['workbench-operation'] : [route];

    for (const section of workbenchSections) {
      section.classList.toggle('workstation-hidden', !visible.includes(section.id || section.getAttribute('aria-labelledby')));
    }
    home.hidden = scenarios.hidden = operation.hidden = false;
    if (currentOperation !== route) {
      currentOperation = route;
      refreshOperation = null;
      operationBody.replaceChildren();
      localStatus(document.querySelector('#workbench-operation-status'), '');
      if (Object.hasOwn(localWorkspaces, route)) {
        const [title, type] = localWorkspaces[route];
        document.querySelector('#workbench-operation-title').textContent = title;
        refreshOperation = buildOperations(operationBody, type, account, document.querySelector('#workbench-operation-status'));
      }
    }
    renderTotals();
  }

  function dialog(name) {
    if (name === 'reminders') {
      openModule({ title: '顧客預約提醒展示', reminders: true });
    } else if (Object.hasOwn(modules, name)) {
      openModule(modules[name]);
    }
  }

  sidebar.addEventListener('click', event => {
    const link = event.target.closest('[data-route]');
    if (!link || link.hidden || !account) return;
    event.preventDefault();
    closeMobileNav();
    if ((link.dataset.kind === 'modal' || link.dataset.kind === 'drawer') && navToggle.offsetWidth) navToggle.focus();
    if (link.dataset.kind === 'modal') dialog(link.dataset.route);
    else if (link.dataset.kind === 'drawer') openWorkbenchDrawer();
    else go(link.dataset.route);
  });
  home.addEventListener('click', event => {
    const button = event.target.closest('[data-workbench-dialog]');
    if (button) dialog(button.dataset.workbenchDialog);
  });
  exhibitionReturn.addEventListener('click', event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    go('overview');
  }, { capture: true });
  document.querySelector('#workbench-drawer-tasks').addEventListener('click', () => {
    workbenchDrawer.close();
    go('smart-tasks');
  });
  document.querySelector('#workbench-drawer-close').addEventListener('click', () => workbenchDrawer.close());
  window.addEventListener('message', event => {
    if (event.origin !== snapshotChannel.cockpit || event.source !== workbenchCockpit.contentWindow ||
        !workbenchDrawer.open || !snapshotChannel.matches(event.data, 'drawer-close')) return;
    workbenchDrawer.close();
  });
  window.addEventListener('hashchange', () => {
    renderRoute();
    window.scrollTo(0, 0);
    const focus = Object.hasOwn(localWorkspaces, navigateRoute())
      ? document.querySelector('#workbench-operation-title') : viewTitle;
    focus.focus({ preventScroll: true });
  });
  window.addEventListener('hongmao-view-change', renderRoute);
  window.addEventListener('hongmao-workbench-refresh', renderTotals);
  window.addEventListener('hongmao-workbench-exit', () => {
    history.replaceState(null, '', location.pathname + '#overview');
    startDemo('staff', true);
  });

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
    if (!choice || !account) return;
    if (!enterScenarioRoute(choice.dataset.workbenchScenario)) {
      localStatus(dataStatus, '無法啟動情境，請確認瀏覽器允許本機展示資料。', true);
      return;
    }
    history.replaceState(null, '', location.pathname + '?scenario=' + choice.dataset.workbenchScenario + '#scenarios');
    clearAiSession();
    renderRoute();
    refreshDemo();
    scenarioPanel.scrollIntoView({ block: 'start' });
  });
  document.querySelector('#workbench-free').addEventListener('click', () => {
    try {
      demoStore.exitScenario();
      history.replaceState(null, '', location.pathname + '#scenarios');
      clearAiSession();
      refreshDemo();
    } catch (error) {
      localStatus(dataStatus, demoError(error), true);
    }
  });

  if (!account) startDemo('staff', true);
  else renderRoute();
}
