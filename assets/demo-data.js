'use strict';

const demoDates = ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
const demoDate = demoDates.at(-1);
const demoKey = 'hongmao.exhibition.operations.v1';
const demoEvent = 'hongmao-demo-change';
const demoResetEvent = 'hongmao-demo-reset';
const scenarioKey = 'hongmao.exhibition.scenario-session.v1';
let scenarioContext = null;

function initialDemoData() {
  const products = [
    { id: 'beans', name: '示範烘焙咖啡豆', unit: '包', price: 380, cost: 165 },
    { id: 'filters', name: '示範濾紙', unit: '盒', price: 120, cost: 45 },
    { id: 'coffee', name: '示範手沖咖啡', unit: '杯', price: 160, cost: 62 }
  ];
  const customers = [
    { id: 'C01', name: '示範顧客甲', followup: '待跟進' },
    { id: 'C02', name: '示範顧客乙', followup: '已跟進' }
  ];
  const orders = demoDates.flatMap((date, day) => {
    const count = [18, 24, 21, 30, 25, 34, 28][day];
    return Array.from({ length: count }, (_, index) => {
      const product = products[index % products.length];
      const state = date === demoDate && index < 4 ? '待確認'
        : date === demoDate && index < 6 ? '已確認' : '已取貨';
      return {
        id: 'O-' + date.slice(5).replace('-', '') + '-' + String(index + 1).padStart(2, '0'),
        date, pickup: '11:30', customerId: customers[index % customers.length].id,
        state, completedDate: state === '已取貨' ? date : null,
        lines: [{ productId: product.id, quantity: index % 3 + 1, price: product.price, cost: product.cost }]
      };
    });
  });
  return {
    products, customers, orders,
    inventory: [
      { id: 'beans', quantity: 12, safety: 6, target: 18, reported: false },
      { id: 'filters', quantity: 2, safety: 5, target: 12, reported: false },
      { id: 'coffee', quantity: 18, safety: 8, target: 25, reported: false }
    ],
    stockHistory: [2, 1, 0, 3, 2, 2],
    replenishments: [],
    messages: [
      { id: 'M01', customerId: 'C01', text: '請問週末可以到店取貨嗎？', state: '待處理', reply: '' },
      { id: 'M02', customerId: 'C02', text: '想確認設備的保養時間。', state: '待處理', reply: '' }
    ],
    bookings: [{ id: 102, customerId: 'C02', machine_type: '家用全自動咖啡機', service_type: '定期保養',
      preferred_date: '2026-12-05', preferred_period: '上午 10:00', booking_status: '待處理',
      description: '示範定期清潔及檢查。', urgency_level: '低', notification_status: '展示未通知' }],
    repairs: [{ id: 101, customerId: 'C01', machine_type: '家用半自動咖啡機', service_type: '故障維修',
      preferred_date: '2026-12-04', preferred_period: '下午 14:00', booking_status: '待處理',
      description: '示範機器異常，需檢查。', urgency_level: '高', notification_status: '展示未通知' }],
    maintenance: [
      { id: 201, customerId: 'C01', model: '展示 HC-01', next_maintenance_date: '2026-12-04', reminder_status: '未提醒', is_due: true },
      { id: 202, customerId: 'C02', model: '展示 HC-02', next_maintenance_date: '2026-12-08', reminder_status: '未提醒', is_due: false }
    ],
    employees: [
      { id: 'staff', name: '林店員', rate: 210 },
      { id: 'manager', name: '陳店長', rate: 270 },
      { id: 'relief', name: '周支援員（虛構）', rate: 200 }
    ],
    shifts: [
      { id: 'S01', employeeId: 'staff', date: demoDate, start: '09:00', end: '17:00', absent: false },
      { id: 'S02', employeeId: 'manager', date: demoDate, start: '11:00', end: '19:00', absent: false },
      { id: 'S03', employeeId: 'relief', date: demoDate, start: '11:00', end: '15:00', absent: false }
    ]
  };
}

const demoCollections = Object.keys(initialDemoData());

// The adapter only accepts local demonstration records.
const demoStorage = {
  read() {
    const saved = scenarioContext ? sessionStorage.getItem(scenarioKey) : localStorage.getItem(demoKey);
    if (scenarioContext && !saved) throw new Error('情境資料已結束，請返回展覽首頁重新開始。');
    if (!saved) return { data: initialDemoData(), updatedAt: null };
    const data = JSON.parse(saved);
    if (!data || !demoCollections.every(key => Array.isArray(data[key]))) {
      throw new Error('本機展示資料格式異常，請由店長重置。');
    }
    const { updatedAt, scenarioId, ...records } = data;
    if (scenarioContext && scenarioId !== scenarioContext.id) throw new Error('情境資料已變更，請重新開始。');
    return { data: records, updatedAt: typeof updatedAt === 'string' && Number.isFinite(Date.parse(updatedAt)) ? updatedAt : null };
  },
  write(data, updatedAt = new Date().toISOString()) {
    const records = { ...data, updatedAt };
    if (scenarioContext) sessionStorage.setItem(scenarioKey, JSON.stringify({ ...records, scenarioId: scenarioContext.id }));
    else localStorage.setItem(demoKey, JSON.stringify(records));
  }
};

const demoStore = {
  read: () => demoStorage.read().data,
  readWithMetadata: () => demoStorage.read(),
  scenario: () => scenarioContext,
  enterScenario(id, seed, resume = false) {
    scenarioContext = { id, seed };
    try {
      if (resume) demoStorage.read();
      else demoStorage.write(seed());
    } catch (error) {
      scenarioContext = null;
      throw error;
    }
  },
  exitScenario() {
    if (!scenarioContext) return;
    sessionStorage.removeItem(scenarioKey);
    scenarioContext = null;
    window.dispatchEvent(new Event(demoResetEvent));
  },
  async update(change, { preserveUpdatedAt = false } = {}) {
    const context = scenarioContext;
    const apply = () => {
      if (context !== scenarioContext) throw new Error('此情境已結束。');
      const { data, updatedAt } = demoStorage.read();
      if (change(data) === false) return false;
      demoStorage.write(data, preserveUpdatedAt ? updatedAt : undefined);
      return true;
    };
    const saved = !context && navigator.locks ? await navigator.locks.request(demoKey, apply) : apply();
    if (saved) window.dispatchEvent(new Event(demoEvent));
  },
  async reset() {
    const context = scenarioContext;
    const apply = () => {
      if (context !== scenarioContext) throw new Error('此情境已結束。');
      demoStorage.write(context ? context.seed() : initialDemoData());
    };
    if (!context && navigator.locks) await navigator.locks.request(demoKey, apply);
    else apply();
    if (context) window.dispatchEvent(new Event(demoResetEvent));
    window.dispatchEvent(new Event(demoEvent));
  }
};

function stockState(item) {
  if (item.quantity === 0) return '缺料';
  return item.quantity < item.safety ? '低於安全庫存' : '正常';
}

function orderTotal(order, field) {
  return order.lines.reduce((total, line) => total + line.quantity * line[field], 0);
}

function demoStatistics(data) {
  return demoDates.map((date, index) => {
    const completed = data.orders.filter(order => order.state === '已取貨' && order.completedDate === date);
    const revenue = completed.reduce((sum, order) => sum + orderTotal(order, 'price'), 0);
    const cost = completed.reduce((sum, order) => sum + orderTotal(order, 'cost'), 0);
    return {
      date: date.slice(5).replace('-', '/'),
      orders: data.orders.filter(order => order.date === date && order.state !== '已取消').length,
      revenue, cost, profit: revenue - cost,
      completed: completed.length,
      average: completed.length ? revenue / completed.length : null,
      stock: date === demoDate ? data.inventory.filter(item => stockState(item) !== '正常').length : data.stockHistory[index]
    };
  });
}

function demoStaffing(data) {
  return ['11:00', '12:00', '13:00', '14:00'].map(time => {
    const required = 2;
    const assigned = data.shifts.filter(shift =>
      shift.date === demoDate && !shift.absent && shift.start <= time && shift.end > time
    ).length;
    return { time, required, assigned, gap: Math.max(0, required - assigned) };
  });
}
