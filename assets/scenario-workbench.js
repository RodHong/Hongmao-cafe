'use strict';

const scenarioPanel = document.querySelector('#scenario-panel');
const scenarioStatus = document.querySelector('#scenario-status');
const scenarioLoginError = document.querySelector('#scenario-login-error');
const scenarioReset = document.querySelector('#scenario-reset');

const scenarioMetrics = {
  absent: { label: '缺勤班次', read: data => data.shifts.filter(shift => shift.date === demoDate && shift.absent).length },
  gaps: { label: '人力不足時段', read: data => demoStaffing(data).filter(slot => slot.gap > 0).length },
  stock: { label: '庫存異常', read: data => data.inventory.filter(item => stockState(item) !== '正常').length },
  reported: { label: '異常回報', read: data => data.inventory.filter(item => item.reported).length },
  replenishments: { label: '待處理補貨申請', read: data => data.replenishments.filter(request => request.state === '待處理').length },
  orders: { label: '待確認訂單', read: data => data.orders.filter(order => order.date === demoDate && order.state === '待確認').length },
  messages: { label: '待處理留言', read: data => data.messages.filter(message => message.state === '待處理').length },
  bookings: { label: '待確認預約', read: data => data.bookings.filter(booking => booking.booking_status === '待處理').length },
  revenue: { label: '展示營收', read: data => demoStatistics(data).at(-1).revenue, currency: true }
};

function enterScenarioRoute(id, resume = false) {
  if (!Object.hasOwn(demoScenarios, id)) return false;
  try {
    demoStore.enterScenario(id, () => scenarioSeed(id), resume);
    aiLastAnalysis = null;
    return true;
  } catch {
    localStatus(scenarioLoginError, '無法讀取分頁情境。請返回展覽首頁重新開始。', true);
    return false;
  }
}

function renderScenario(data) {
  const context = demoStore.scenario();
  scenarioPanel.hidden = !context;
  if (!context) return;
  const scenario = demoScenarios[context.id];
  const managerView = Boolean(account?.canManage && !managerPanel.hidden);
  document.querySelector('#scenario-title').textContent = scenario.title;
  document.querySelector('#scenario-context').textContent = scenario.context;
  document.querySelector('#scenario-guide').textContent = managerView ? scenario.manager : scenario.staff;
  const actions = document.querySelector('#scenario-actions');
  const view = managerView ? 'manager' : 'staff';

  if (actions.dataset.view !== view || actions.dataset.scenario !== context.id) {
    actions.dataset.view = view;
    actions.dataset.scenario = context.id;
    const available = managerView ? scenario.managerActions : scenario.staffActions;
    actions.replaceChildren(...available.map(key => {
      const module = (managerView ? management : modules)[key];
      const button = element('button', key === 'staff-work' ? '切到店員工作台' : module.title, 'logout');
      button.type = 'button';
      button.addEventListener('click', () => {
        if (!demoStore.scenario() || !account) return;
        if (managerView) {
          if (!account.canManage || managerPanel.hidden) return;
          if (key === 'staff-work' && document.documentElement.dataset.workbench === 'spa') location.hash = 'staff-tasks';
          else if (key === 'staff-work') showView('staff');
          else openModule(module);
        } else if (!staffPanel.hidden) {
          openModule(module);
        }
      });
      return button;
    }));
    if (managerView) {
      const analysis = element('a', '本機規則式營運分析 →', 'logout');
      analysis.href = '#manager-analysis';
      actions.append(analysis);
    } else {
      actions.append(element('small', '本機規則式營運分析由店長工作台提供。', 'muted'));
    }
  }

  const metrics = document.querySelector('#scenario-metrics');
  const baseline = context.seed();
  metrics.replaceChildren(...scenario.metrics.map(key => {
    const { label, read, currency } = scenarioMetrics[key];
    const before = read(baseline);
    const after = read(data);
    const delta = after - before;
    const format = value => currency ? money(value) : String(value);
    const change = (delta > 0 ? '+' : delta < 0 ? '−' : '') + format(Math.abs(delta));
    const card = element('div', null, 'scenario-metric');
    card.dataset.metric = key;
    card.append(element('strong', label), element('small', '起始 ' + format(before) + ' → 目前 ' + format(after)),
      element('small', '差異 ' + change));
    return card;
  }));
}

scenarioReset.addEventListener('click', async () => {
  if (!account || !demoStore.scenario()) return;
  scenarioReset.disabled = true;
  try {
    await demoStore.reset();
    localStatus(scenarioStatus, '已恢復此情境的起始資料及比較指標。');
  } catch (error) {
    localStatus(scenarioStatus, demoError(error), true);
  } finally {
    scenarioReset.disabled = false;
  }
});
