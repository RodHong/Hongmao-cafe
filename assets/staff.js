'use strict';

const accounts = Object.freeze({
  staff: { id: 'staff', name: '林店員', role: '店員', canManage: false },
  manager: { id: 'manager', name: '陳店長', role: '店長', canManage: true }
});

const views = {
  staff: {
    title: '店員工作台',
    description: '查看今日待辦及門市日常作業。'
  },
  manager: {
    title: '店長管理中心',
    description: '掌握門市營運、關注待處理事項。'
  }
};

const workspace = document.querySelector('#workspace');
const viewTitle = document.querySelector('#view-title');
const viewDescription = document.querySelector('#view-description');
const viewButtons = document.querySelectorAll('#switcher [data-view]');
const navLinks = document.querySelectorAll('[data-nav]');
const staffPanel = document.querySelector('#staff-panel');
const managerPanel = document.querySelector('#manager-panel');
let account;

function showView(view) {
  closeMobileNav();
  viewTitle.textContent = views[view].title;
  viewDescription.textContent = views[view].description;
  staffPanel.hidden = view !== 'staff';
  managerPanel.hidden = view !== 'manager';
  renderPartnerSystems(staffPanel, view === 'staff' ? view : null);
  renderPartnerSystems(managerPanel, view === 'manager' ? view : null);
  for (const link of navLinks) link.hidden = link.dataset.nav !== view;
  for (const button of viewButtons) button.setAttribute('aria-pressed', String(button.dataset.view === view));
  refreshDemo();
  window.dispatchEvent(new Event('hongmao-view-change'));
}

function selectWorkView(role) {
  account = accounts[role];
  document.querySelector('#account-name').textContent = account.name;
  document.querySelector('#account-role').textContent = account.role + '工作介面';
  document.querySelector('#avatar').textContent = account.name[0];
  workspace.hidden = false;
  showView(role);
}

for (const button of viewButtons) {
  button.addEventListener('click', () => {
    const params = new URLSearchParams(location.search);
    params.set('experience', button.dataset.view);
    const hash = location.hash === '#scenarios' ? '#scenarios' : '#overview';
    history.replaceState(null, '', location.pathname + '?' + params + hash);
    if (moduleDialog.open) moduleDialog.close();
    selectWorkView(button.dataset.view);
    viewTitle.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  });
}

const modules = {
  orders: { title: '訂單處理', type: 'orders' },
  messages: { title: '顧客留言管理', type: 'messages' },
  stock: { title: '庫存查詢與異常提醒', type: 'stock' },
  service: { title: '維修及保養案件', serviceView: 'repair' },
  bookings: { title: '顧客預約查詢', serviceView: 'booking' },
  shift: { title: '個人班表', type: 'shift' }
};

const moduleDialog = document.querySelector('#module-dialog');
const moduleSample = document.querySelector('#module-sample');
const operationPanel = document.querySelector('#module-operations');
const operationStatus = document.querySelector('#operation-status');
const servicePreview = document.querySelector('#service-preview');
const dataStatus = document.querySelector('#data-status');
let redrawOperations = null;

staffPanel.addEventListener('click', event => {
  const button = event.target.closest('[data-module]');
  if (!button || !account || staffPanel.hidden) return;
  openModule(modules[button.dataset.module]);
});

function openModule(module) {
  document.querySelector('#module-title').textContent = module.title;
  document.querySelector('#module-integration').textContent = module.integration || '正式系統待整合。本機操作只更新虛構資料。';
  localStatus(operationStatus, '');
  moduleSample.replaceChildren();
  redrawOperations = null;
  const usesService = Boolean(module.serviceView);
  const reminders = document.querySelector('#workbench-reminders');
  reminders.hidden = !module.reminders;
  if (module.reminders && !reminders.hasAttribute('src')) reminders.src = './appointment-reminders.html';
  moduleDialog.classList.toggle('reminder-dialog', Boolean(module.reminders));
  moduleDialog.querySelector('.integration-note').hidden = Boolean(module.reminders);
  moduleDialog.classList.toggle('service-dialog', usesService);
  moduleDialog.classList.toggle('operation-dialog', Boolean(module.type));
  moduleSample.hidden = !module.sample;
  operationPanel.hidden = !module.type;
  servicePreview.hidden = !usesService;
  if (usesService) {
    servicePreview.src = './service.html?mode=embedded-demo&view=' + module.serviceView;
  }
  for (const [label, value] of module.sample ?? []) {
    moduleSample.append(element('dt', label), element('dd', value));
  }
  if (module.type) redrawOperations = buildOperations(operationPanel, module.type, account, operationStatus);
  moduleDialog.showModal();
}

document.querySelector('#module-close').addEventListener('click', () => moduleDialog.close());
moduleDialog.addEventListener('close', () => {
  redrawOperations = null;
  if (servicePreview.hasAttribute('src')) servicePreview.removeAttribute('src');
});

function sendServiceSnapshot() {
  if (!account || !moduleDialog.open || servicePreview.hidden) return;
  try {
    const demo = demoStore.read();
    const label = row => ({ ...row, customer_name: named(demo, 'customers', row.customerId) });
    const repairs = [...demo.repairs, ...demo.bookings].map(label);
    const maintenance = demo.maintenance.map(label);
    servicePreview.contentWindow.postMessage({ type: 'hongmao-demo-snapshot', data: {
      repairs, maintenance,
      summary: {
        maintenance_total: maintenance.length,
        maintenance_due: maintenance.filter(row => row.is_due).length,
        maintenance_reminded: maintenance.filter(row => row.reminder_status === '已提醒').length
      }
    } }, '*');
  } catch (error) {
    localStatus(operationStatus, demoError(error), true);
  }
}

window.addEventListener('message', async event => {
  if (event.source !== servicePreview.contentWindow || event.origin !== 'null' ||
      !account || !moduleDialog.open || servicePreview.hidden) return;
  if (event.data?.type === 'hongmao-demo-close' && Object.keys(event.data).length === 1) {
    moduleDialog.close();
    return;
  }
  const message = event.data;
  if (!message || typeof message !== 'object') return;
  if (message.type === 'hongmao-demo-ready') sendServiceSnapshot();
  if (message.type !== 'hongmao-demo-case-update') return;
  const { kind, id, current, next } = message;
  const repairStates = ['待處理', '處理中', '已完成', '已取消'];
  if (!Number.isSafeInteger(id) || (kind === 'repairs' && !repairStates.includes(next)) ||
      (kind === 'bookings' && next !== '已確認') || !['repairs', 'bookings'].includes(kind)) return;
  try {
    await demoStore.update(data => {
      const item = record(data, kind, id);
      if (item.booking_status !== current || (kind === 'bookings' && current !== '待處理')) {
        throw new Error('案件狀態已變更，請重新查看。');
      }
      item.booking_status = next;
    });
    localStatus(operationStatus, '展示案件已更新，沒有發送通知。');
  } catch (error) {
    localStatus(operationStatus, demoError(error), true);
    sendServiceSnapshot();
  }
});

const navToggle = document.querySelector('#mobile-nav-toggle');
const workspaceNav = document.querySelector('#workspace-nav');

function closeMobileNav() {
  navToggle.setAttribute('aria-expanded', 'false');
}

navToggle.addEventListener('click', () => {
  const isOpen = navToggle.getAttribute('aria-expanded') === 'true';
  navToggle.setAttribute('aria-expanded', String(!isOpen));
});

workspaceNav.addEventListener('click', event => {
  if (document.documentElement.dataset.workbench === 'spa') return;
  const link = event.target.closest('a');
  if (!link) return;
  if (navToggle.getAttribute('aria-expanded') === 'true' && navToggle.offsetWidth) {
    const target = document.querySelector(link.hash);
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  }
  closeMobileNav();
});

document.querySelector('.sidebar').addEventListener('keydown', event => {
  if (event.key !== 'Escape' || navToggle.getAttribute('aria-expanded') !== 'true' || !navToggle.offsetWidth) return;
  closeMobileNav();
  navToggle.focus();
});

const series = {
  revenue: { label: '營收', format: money },
  orders: { label: '訂單', format: value => value + ' 筆' },
  stock: { label: '庫存異常', format: value => value + ' 項' }
};
const kpis = {
  revenue: { title: '今日營收', format: money, description: today => '展示日完成取貨 ' + today.completed + ' 筆，只認列一次。' },
  orders: { title: '今日訂單數', format: series.orders.format, description: () => '展示日建立的訂單，不含已取消。' },
  profit: { title: '毛利', format: money, description: today => money(today.revenue) + ' − 商品展示成本 ' + money(today.cost) },
  average: { title: '平均客單價', format: value => value === null ? '—' : money(value), description: today => today.completed ? money(today.revenue) + ' ÷ 已取貨 ' + today.completed + ' 筆' : '目前沒有已取貨訂單。' }
};
const management = {
  payroll: { title: '智慧排班與薪資', type: 'payroll' },
  stock: { title: '智慧庫存及叫貨', type: 'managerStock' },
  customers: { title: '顧客管理', type: 'customers' },
  service: { title: '維修保養管理', serviceView: 'care', integration: '後續預約提醒待整合。此處只更新本機展示案件。' },
  settings: { title: '展示資料設定', type: 'settings' }
};

const kpiContainer = document.querySelector('#manager-kpis');
for (const [key, metric] of Object.entries(kpis)) {
  const button = document.createElement('button');
  const title = document.createElement('span');
  const value = document.createElement('strong');
  const hint = document.createElement('small');
  button.type = 'button';
  button.className = 'panel kpi-action';
  button.dataset.kpi = key;
  title.textContent = metric.title;
  value.textContent = '—';
  hint.textContent = '查看明細 →';
  button.append(title, value, hint);
  kpiContainer.append(button);
}

const bars = document.querySelector('#manager-bars');
const chartReadout = document.querySelector('#chart-readout');
const seriesButtons = managerPanel.querySelectorAll('[data-series]');
let demoWeek = [];
let activeSeries = 'revenue';
let activeDay = demoDates.length - 1;

function selectChartDay(index) {
  activeDay = index;
  for (const button of bars.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.day) === index));
  }
  const day = demoWeek[index];
  const metric = series[activeSeries];
  chartReadout.textContent = day.date + ' · ' + metric.label + ' ' + metric.format(day[activeSeries]);
}

function renderChart() {
  const metric = series[activeSeries];
  const scale = Math.max(1, ...demoWeek.map(day => day[activeSeries]));
  for (const button of seriesButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.series === activeSeries));
  }
  bars.replaceChildren();
  demoWeek.forEach((day, index) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const bar = document.createElement('i');
    const label = document.createElement('span');
    button.type = 'button';
    button.dataset.day = index;
    button.setAttribute('aria-label', day.date + ' ' + metric.label + ' ' + metric.format(day[activeSeries]));
    bar.style.setProperty('--bar-size', Math.max(2, day[activeSeries] / scale * 112) + 'px');
    bar.setAttribute('aria-hidden', 'true');
    label.textContent = day.date;
    button.append(bar, label);
    item.append(button);
    bars.append(item);
  });
  selectChartDay(activeDay);
}

function refreshDemo() {
  if (!account) return;
  let display;
  try {
    const current = demoStore.readWithMetadata();
    const { data } = current;
    demoWeek = demoStatistics(data);
    const pending = data.orders.filter(order => order.date === demoDate && order.state === '待確認').length;
    const messages = data.messages.filter(message => message.state === '待處理').length;
    const today = demoWeek.at(-1);
    document.querySelector('#pending-orders').textContent = pending + ' 筆';
    document.querySelector('#pending-messages').textContent = messages + ' 則';
    document.querySelector('#stock-alerts').textContent = today.stock + ' 項';
    document.querySelector('#manager-stock-alerts').textContent = '庫存異常 ' + today.stock + ' 項';
    document.querySelector('#task-count').textContent = [pending, messages, today.stock].filter(Boolean).length;
    for (const button of kpiContainer.querySelectorAll('[data-kpi]')) {
      const key = button.dataset.kpi;
      button.querySelector('strong').textContent = kpis[key].format(today[key]);
    }
    if (!managerPanel.hidden) renderChart();
    renderScenario(data);
    refreshSmartTaskCenter(data);
    display = current;
    localStatus(dataStatus, '');
  } catch (error) {
    demoWeek = [];
    clearSmartTaskCenter();
    for (const id of ['pending-orders', 'pending-messages', 'stock-alerts', 'task-count']) {
      document.getElementById(id).textContent = '—';
    }
    for (const value of kpiContainer.querySelectorAll('strong')) value.textContent = '—';
    document.querySelector('#manager-stock-alerts').textContent = '庫存異常 —';
    bars.replaceChildren();
    chartReadout.textContent = '';
    localStatus(dataStatus, demoError(error), true);
  }
  redrawOperations?.();
  sendServiceSnapshot();
  window.dispatchEvent(new CustomEvent('hongmao-workbench-refresh', { detail: display }));
}

window.addEventListener(demoEvent, refreshDemo);
window.addEventListener('storage', event => {
  if (event.key === demoKey || event.key === null) refreshDemo();
});

managerPanel.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || !account?.canManage || managerPanel.hidden) return;

  if (button.dataset.series && demoWeek.length) {
    activeSeries = button.dataset.series;
    renderChart();
  } else if (button.dataset.day !== undefined) {
    selectChartDay(Number(button.dataset.day));
  } else if (button.dataset.kpi && demoWeek.length) {
    const key = button.dataset.kpi;
    const metric = kpis[key];
    const today = demoWeek.at(-1);
    openModule({
      ...metric,
      sample: [['展示數值', metric.format(today[key])], ['展示口徑', metric.description(today)]]
    });
  } else if (button.dataset.management) {
    const action = button.dataset.management;
    if (document.documentElement.dataset.workbench === 'spa' &&
        ['payroll', 'customers', 'stock'].includes(action)) {
      location.hash = { payroll: 'schedule', customers: 'customers', stock: 'inventory' }[action];
    } else {
      openModule(management[action]);
    }
  }
});

// Direct role links choose a fictional presentation, with no account flow.
const demoOptions = new URLSearchParams(location.search);
const requestedRole = demoOptions.getAll('experience');
const requestedScenario = demoOptions.getAll('scenario');
const validRole = requestedRole.length === 1 && Object.hasOwn(accounts, requestedRole[0]);
const role = validRole ? requestedRole[0] :
  (!requestedRole.length && /^#manager-/.test(location.hash) ? 'manager' : 'staff');
if (requestedScenario.length && (requestedScenario.length !== 1 ||
    !enterScenarioRoute(requestedScenario[0], true) && !enterScenarioRoute(requestedScenario[0]))) {
  demoOptions.delete('scenario');
  history.replaceState(null, '', location.pathname + (demoOptions.size ? '?' + demoOptions : '') + '#scenarios');
  localStatus(scenarioRouteStatus, '沒有找到可載入的展示情境，請從展覽專區重新選擇。', true);
}
selectWorkView(role);
