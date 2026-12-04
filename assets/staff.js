'use strict';

const accounts = Object.freeze({
  staff: { name: '林店員', role: '店員', canManage: false },
  manager: { name: '陳店長', role: '店長', canManage: true }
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

const login = document.querySelector('#login');
const loginForm = document.querySelector('#login-form');
const workspace = document.querySelector('#workspace');
const switcher = document.querySelector('#switcher');
const viewTitle = document.querySelector('#view-title');
const viewDescription = document.querySelector('#view-description');
const viewButtons = switcher.querySelectorAll('[data-view]');
const navLinks = document.querySelectorAll('[data-nav]');
const staffPanel = document.querySelector('#staff-panel');
const managerPanel = document.querySelector('#manager-panel');

const exhibitionReturn = document.querySelector('#exhibition-return');
const logout = document.querySelector('#logout');
let account = null;
let exhibitionSession = false;

function showView(view) {
  if (!account || (view === 'manager' && !account.canManage)) return;

  closeMobileNav();
  if (view === 'manager') renderChart();
  viewTitle.textContent = views[view].title;
  viewDescription.textContent = views[view].description;
  staffPanel.hidden = view !== 'staff';
  managerPanel.hidden = view !== 'manager';

  for (const link of navLinks) {
    link.hidden = link.dataset.nav !== view;
  }
  for (const button of viewButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }

  viewTitle.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function startDemo(role, fromExhibition = false) {
  if (!Object.hasOwn(accounts, role)) return;

  exhibitionSession = fromExhibition;
  account = accounts[role];
  document.querySelector('#account-name').textContent = account.name;
  document.querySelector('#account-role').textContent = account.role + (exhibitionSession ? '體驗身分' : '展示帳號');
  document.querySelector('#avatar').textContent = account.name[0];
  document.querySelector('#workspace-mode').textContent = exhibitionSession ? '展覽體驗' : '展示模式';
  exhibitionReturn.hidden = !exhibitionSession;
  logout.textContent = exhibitionSession ? '結束體驗' : '登出';
  switcher.hidden = !account.canManage;
  login.hidden = true;
  workspace.hidden = false;
  showView(account.canManage ? 'manager' : 'staff');
}

loginForm.addEventListener('submit', event => {
  event.preventDefault();
  startDemo(new FormData(loginForm).get('role'));
});

for (const button of viewButtons) {
  button.addEventListener('click', () => showView(button.dataset.view));
}

function endDemo() {
  const returnToExhibition = exhibitionSession;
  account = null;
  exhibitionSession = false;
  closeMobileNav();
  workspace.hidden = true;
  login.hidden = false;
  loginForm.reset();
  activeSeries = 'revenue';
  activeDay = demoWeek.length - 1;
  history.replaceState(null, '', location.pathname + location.search);
  if (returnToExhibition) {
    location.replace(exhibitionReturn.href);
    return;
  }
  document.querySelector('#login-title').focus();
}

logout.addEventListener('click', endDemo);
exhibitionReturn.addEventListener('click', event => {
  event.preventDefault();
  endDemo();
});

const modules = {
  orders: {
    title: '訂單處理',
    sample: [['訂單', '示範訂單 001'], ['取貨', '今日 11:30 · 門市自取'], ['狀態', '待確認']],
    integration: '已確認既有訂單系統的員工入口。待確認帳號授權與測試環境。'
  },
  messages: {
    title: '顧客留言管理',
    sample: [['留言', '示範留言 001'], ['內容', '想確認週末是否可到店取貨。'], ['狀態', '待回覆']],
    integration: '已盤點既有留言管理中心。待確認員工可讀範圍與正式回覆權限。'
  },
  stock: {
    title: '庫存查詢與異常提醒',
    sample: [['品項', '示範濾紙'], ['剩餘', '2 盒 · 安全水位 5 盒'], ['狀態', '低於安全水位']],
    integration: '既有入口為庫存試算表。待確認分享權限、欄位定義與異常判定規則。'
  },
  service: {
    title: '維修及保養案件',
    serviceView: 'repair',
    integration: '既有售後頁已有案件查詢。需先確認店員可見案件與欄位，再接入正式資料。'
  },
  bookings: {
    title: '顧客預約查詢',
    serviceView: 'booking',
    integration: '售後頁已有保養預約查詢。其他預約類型、員工查詢入口與資料可見範圍待確認。'
  },
  shift: {
    title: '個人班表',
    sample: [['人員', '目前操作的展示帳號'], ['班別', '12 月 4 日 · 早班'], ['時段', '09:00–17:00']],
    integration: '既有入口為排班試算表。尚未確認只可看本人班表的入口及薪資隔離。'
  }
};

const moduleDialog = document.querySelector('#module-dialog');
const moduleSample = document.querySelector('#module-sample');
const servicePreview = document.querySelector('#service-preview');

staffPanel.addEventListener('click', event => {
  const button = event.target.closest('[data-module]');
  if (!button || !account || staffPanel.hidden) return;

  openModule(modules[button.dataset.module]);
});

function openModule(module) {
  document.querySelector('#module-title').textContent = module.title;
  document.querySelector('#module-integration').textContent = module.integration;
  moduleSample.replaceChildren();
  const usesService = Boolean(module.serviceView);
  moduleDialog.classList.toggle('service-dialog', usesService);
  moduleSample.hidden = usesService;
  servicePreview.hidden = !usesService;
  if (usesService) {
    servicePreview.src = './service.html?mode=embedded-demo&view=' + module.serviceView;
  }
  for (const [label, value] of module.sample ?? []) {
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value;
    moduleSample.append(term, detail);
  }
  moduleDialog.showModal();
}

moduleDialog.addEventListener('close', () => {
  if (servicePreview.src) servicePreview.removeAttribute('src');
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

const demoWeek = [
  { date: '11/28', revenue: 4950, orders: 18, stock: 2 },
  { date: '11/29', revenue: 6600, orders: 24, stock: 1 },
  { date: '11/30', revenue: 5880, orders: 21, stock: 0 },
  { date: '12/01', revenue: 8700, orders: 30, stock: 3 },
  { date: '12/02', revenue: 7250, orders: 25, stock: 2 },
  { date: '12/03', revenue: 9860, orders: 34, stock: 2 },
  { date: '12/04', revenue: 8400, orders: 28, stock: 1 }
];
const today = demoWeek.at(-1);
const demoCost = 3360;
const currency = new Intl.NumberFormat('zh-TW', {
  style: 'currency', currency: 'TWD', maximumFractionDigits: 0
});
const money = value => currency.format(value);
const series = {
  revenue: { label: '營收', format: money },
  orders: { label: '訂單', format: value => value + ' 筆' },
  stock: { label: '庫存異常', format: value => value + ' 項' }
};
const kpis = {
  revenue: { title: '今日營收', value: money(today.revenue), sample: [['展示口徑', '今日訂單金額合計']], integration: '正式營收來源及退款、折扣口徑待確認。' },
  orders: { title: '今日訂單數', value: series.orders.format(today.orders), sample: [['展示明細', '其中 4 筆待確認']], integration: '已知既有收單入口，統計來源與正式計數範圍待確認。' },
  profit: { title: '毛利', value: money(today.revenue - demoCost), sample: [['展示計算', money(today.revenue) + ' − ' + money(demoCost)]], integration: '成本來源及正式毛利口徑待確認。' },
  average: { title: '平均客單價', value: money(today.revenue / today.orders), sample: [['展示計算', money(today.revenue) + ' ÷ ' + today.orders + ' 筆']], integration: '正式計算所採訂單範圍待確認。' }
};
const management = {
  payroll: { title: '智慧排班與薪資', sample: [['覆蓋', '午間示範班需 1 人支援'], ['薪資', '展示區僅呈現管理入口']], integration: '既有排班試算表。需確認班表、薪資權限與隔離環境。' },
  stock: { title: '智慧庫存及叫貨', sample: [['品項', '示範濾紙剩餘 2 盒'], ['建議', '先核對實際庫存與補貨水位']], integration: '既有庫存試算表。需確認異常規則與叫貨權限。' },
  customers: { title: '顧客管理', sample: [['顧客', '示範顧客 001'], ['跟進', '待確認購買後的服務需求']], integration: '已知有留言入口。顧客主檔來源及可見範圍待確認。' },
  service: { title: '維修保養管理', serviceView: 'care', integration: '已有售後查詢頁。管理資料範圍及通知權限待確認。' },
  settings: { title: '管理設定', sample: [['門市', '示範門市'], ['角色', '店長可查看管理區']], integration: '正式角色來源與設定儲存方式待確認。' }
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
  value.textContent = metric.value;
  hint.textContent = '查看明細 →';
  button.append(title, value, hint);
  kpiContainer.append(button);
}

const bars = document.querySelector('#manager-bars');
const chartReadout = document.querySelector('#chart-readout');
const seriesButtons = managerPanel.querySelectorAll('[data-series]');
let activeSeries = 'revenue';
let activeDay = demoWeek.length - 1;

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

managerPanel.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || !account?.canManage || managerPanel.hidden) return;

  if (button.dataset.series) {
    activeSeries = button.dataset.series;
    renderChart();
  } else if (button.dataset.day !== undefined) {
    selectChartDay(Number(button.dataset.day));
  } else if (button.dataset.kpi) {
    const metric = kpis[button.dataset.kpi];
    openModule({
      ...metric,
      sample: [['展示數值', metric.value], ...metric.sample]
    });
  } else if (button.dataset.management) {
    openModule(management[button.dataset.management]);
  }
});

// The URL only chooses a local demonstration profile.
const demoOptions = new URLSearchParams(location.search);
const requestedRole = demoOptions.getAll('experience');
if (requestedRole.length) {
  demoOptions.delete('experience');
  const remainingQuery = demoOptions.toString();
  history.replaceState(null, '', location.pathname + (remainingQuery ? '?' + remainingQuery : ''));
  if (requestedRole.length === 1) startDemo(requestedRole[0], true);
}
