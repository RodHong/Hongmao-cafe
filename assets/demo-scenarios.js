'use strict';

function seedStaffingEmergency(data) {
  for (const shift of data.shifts) {
    if (['S02', 'S03'].includes(shift.id)) shift.absent = true;
  }
}

function seedInventoryEmergency(data) {
  for (const item of data.inventory) {
    if (item.id === 'beans') item.quantity = 0;
    if (item.id === 'filters') item.quantity = 1;
  }
}

function seedBacklog(data) {
  const today = data.orders.filter(order => order.date === demoDate);
  for (const order of today.slice(0, 9)) {
    order.state = '待確認';
    order.completedDate = null;
  }
  for (const [index, text] of ['午間自取是否可以改時間？', '預約保養前需要準備什麼？', '可以確認今天的訂單嗎？'].entries()) {
    data.messages.push({ id: 'M0' + (index + 3), customerId: index % 2 ? 'C02' : 'C01', text, state: '待處理', reply: '' });
  }
  for (const [index, time] of ['上午 11:00', '下午 14:00'].entries()) {
    data.bookings.push({ ...data.bookings[0], id: 103 + index, preferred_period: time });
  }
}

const demoScenarios = {
  staffing: {
    title: '尖峰時段突然缺少兩名員工',
    context: '午餐尖峰即將開始，兩名排班人員臨時缺勤，門市只剩一人可值班。',
    staff: '確認自己的班次，先處理急需取貨的訂單。',
    manager: '檢查尖峰人力缺口，恢復支援班次或調整班表，再確認缺口變化。',
    staffActions: ['shift', 'orders'],
    managerActions: ['payroll', 'staff-work'],
    metrics: ['absent', 'gaps', 'orders'],
    seed: seedStaffingEmergency
  },
  inventory: {
    title: '商品庫存不足及補貨申請',
    context: '咖啡豆已缺料，濾紙也低於安全庫存。需要先回報，再由店長確認補貨量。',
    staff: '在庫存查詢回報缺料或低庫存品項。',
    manager: '檢查庫存回報與建議補貨量，建立展示補貨申請。',
    staffActions: ['stock'],
    managerActions: ['stock', 'staff-work'],
    metrics: ['stock', 'reported', 'replenishments'],
    seed: seedInventoryEmergency
  },
  backlog: {
    title: '訂單、顧客留言及預約待辦累積',
    context: '午間新訂單、顧客留言及保養預約同時累積，需要逐項確認並重新檢視剩餘待辦。',
    staff: '確認訂單、儲存展示回覆，並在售後分頁確認預約。',
    manager: '先檢視營運分析，再切到店員工作台處理待辦並核對剩餘數量。',
    staffActions: ['orders', 'messages', 'bookings'],
    managerActions: ['staff-work'],
    metrics: ['orders', 'messages', 'bookings'],
    seed: seedBacklog
  },
  decision: {
    title: '店長綜合營運分析與決策建議',
    context: '人力缺口、庫存異常與待辦同時出現。店長需要決定先補人、先補貨，還是先消化顧客需求。',
    staff: '從庫存回報與待確認訂單開始，處理後查看指標。',
    manager: '先執行本機規則式分析，再調整人力及建立補貨申請，重新分析並比較前後結果。',
    staffActions: ['stock', 'orders', 'messages', 'bookings'],
    managerActions: ['payroll', 'stock', 'staff-work'],
    metrics: ['gaps', 'stock', 'reported', 'orders', 'messages', 'bookings', 'replenishments', 'revenue'],
    seed(data) {
      seedStaffingEmergency(data);
      seedInventoryEmergency(data);
      seedBacklog(data);
    }
  }
};

function scenarioSeed(id) {
  const data = initialDemoData();
  demoScenarios[id].seed(data);
  return data;
}

const scenarioChoices = document.querySelector('#scenario-choices');
if (scenarioChoices) {
  for (const [id, scenario] of Object.entries(demoScenarios)) {
    const card = document.createElement('li');
    const title = document.createElement('h3');
    const context = document.createElement('p');
    title.textContent = scenario.title;
    context.textContent = scenario.context;
    card.append(title, context);
    for (const [role, label] of [['staff', '以店員開始'], ['manager', '以店長開始']]) {
      const link = document.createElement('a');
      link.href = './workbench.html?experience=' + role + '&scenario=' + id + '#scenarios';
      link.className = role === 'manager' ? 'primary experience-link' : 'logout scenario-entry';
      link.textContent = label;
      link.setAttribute('aria-label', scenario.title + '｜' + label);
      card.append(link);
    }
    scenarioChoices.append(card);
  }
}
