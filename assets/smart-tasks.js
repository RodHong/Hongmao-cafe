'use strict';

const smartPriorities = Object.freeze({ critical: 0, high: 1, normal: 2 });

function detectSmartTasks(data) {
  const alerts = [];
  const add = (key, title, priority, owner, reason, suggestion, module) =>
    alerts.push({ key, title, priority, owner, reason, suggestion, module });

  for (const item of data.inventory) {
    const status = stockState(item);
    if (status === '正常') continue;
    const product = data.products.find(row => row.id === item.id);
    if (!product) continue;
    add('stock:' + item.id, product.name + '｜' + status,
      status === '缺料' ? 'critical' : 'high', 'staff',
      `目前庫存 ${item.quantity} ${product.unit}，安全庫存 ${item.safety} ${product.unit}。`,
      '核對實際庫存並回報，需補貨時轉交店長。', 'stock');
  }

  const gaps = demoStaffing(data).filter(slot => slot.gap > 0);
  if (gaps.length) {
    const absent = data.shifts.filter(shift => shift.date === demoDate && shift.absent).length;
    add('staffing', '尖峰時段人力不足', gaps.length > 1 || gaps.some(slot => slot.gap > 1) ? 'critical' : 'high',
      'manager', `今日有 ${absent} 筆缺勤班次。人力缺口：${gaps.map(slot => slot.time + ' 缺 ' + slot.gap + ' 人').join('、')}。`,
      '核對出勤並調整支援班表，到期前再確認缺口。', 'payroll');
  }

  const orders = data.orders.filter(order => order.date === demoDate && order.state === '待確認').length;
  if (orders) add('orders', '待確認訂單', orders >= 5 ? 'high' : 'normal', 'staff',
    `今日有 ${orders} 筆訂單尚待確認。`, '依取貨時段核對訂單並完成確認。', 'orders');

  const messages = data.messages.filter(message => message.state === '待處理').length;
  if (messages) add('messages', '顧客留言待回覆', messages >= 4 ? 'high' : 'normal', 'staff',
    `目前有 ${messages} 則顧客留言待處理。`, '逐筆查看問題並記錄展示回覆。', 'messages');

  const repairs = data.repairs.filter(item => ['待處理', '處理中'].includes(item.booking_status));
  const urgent = repairs.filter(item => item.urgency_level === '高').length;
  if (repairs.length) add('repairs', '售後案件待追蹤', urgent || repairs.length >= 3 ? 'high' : 'normal', 'staff',
    `共有 ${repairs.length} 件維修尚未結案，其中 ${urgent} 件標示高急迫。`,
    '先查看高急迫案件，更新處理進度或轉交店長。', 'service');

  const due = data.maintenance.filter(item => item.is_due && item.reminder_status !== '已提醒').length;
  if (due) add('maintenance', '保養到期待追蹤', 'normal', 'manager',
    `有 ${due} 筆展示保養紀錄已到期，尚未標示已提醒。`,
    '核對保養紀錄與後續安排。', 'maintenance');

  const tomorrow = new Date(Date.parse(demoDate + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
  const bookings = data.bookings.filter(item =>
    [demoDate, tomorrow].includes(item.preferred_date) && ['待處理', '已確認'].includes(item.booking_status));
  if (bookings.length) {
    const pending = bookings.filter(item => item.booking_status === '待處理').length;
    add('bookings', '即將到期的預約', pending ? 'high' : 'normal', 'staff',
      `今日及翌日有 ${bookings.length} 筆希望到店的預約，其中 ${pending} 筆尚待確認。`,
      '核對保養預約的希望時段與確認狀態。', 'bookings');
  }
  return alerts;
}

function reconcileSmartTasks(data, now = new Date().toISOString()) {
  const alerts = new Map(detectSmartTasks(data).map(alert => [alert.key, alert]));
  const previous = Array.isArray(data.smartTasks) ? data.smartTasks : [];
  let changed = false;
  const rows = previous.map(row => {
    if (row.resolvedAt || row.manual === true) return row;
    const alert = alerts.get(row.alert.key);
    alerts.delete(row.alert.key);
    if (!alert) {
      changed = true;
      return {
        ...row, status: 'completed', resolvedAt: now, updatedAt: now,
        resolvedAutomatically: row.status !== 'completed',
        completedAt: row.completedAt ?? now
      };
    }
    if (JSON.stringify(row.alert) === JSON.stringify(alert)) return row;
    changed = true;
    if (smartPriorities[alert.priority] < smartPriorities[row.alert.priority] && row.status === 'completed') {
      return { ...row, alert, status: 'pending', completedAt: null, updatedAt: now };
    }
    return { ...row, alert };
  });
  for (const alert of alerts.values()) {
    const occurrence = previous.filter(row => row.alert.key === alert.key).length + 1;
    rows.push({
      id: alert.key + '/' + occurrence, alert, assignedTo: alert.owner, status: 'pending',
      createdAt: now, updatedAt: now, startedAt: null, completedAt: null, handedOffAt: null, resolvedAt: null
    });
    changed = true;
  }
  return { rows, changed };
}

function smartTaskVisible(row, role) {
  return role === 'manager' || (role === 'staff' && row.alert.owner === 'staff');
}

function smartTaskActions(row, role) {
  if (!smartTaskVisible(row, role) || row.status === 'completed' ||
      (role === 'staff' && row.assignedTo === 'manager')) return [];
  return [
    row.status === 'pending' ? 'start' : 'complete',
    ...(row.assignedTo === 'staff' ? ['transfer'] : [])
  ];
}

function updateSmartTask(data, id, action, role, now = new Date().toISOString()) {
  const { rows } = reconcileSmartTasks(data, now);
  const row = rows.find(item => item.id === id);
  if (!row || !smartTaskActions(row, role).includes(action)) {
    throw new Error('任務狀態或展示權責已變更，請重新確認。');
  }
  row.updatedAt = now;
  if (action === 'start') {
    row.status = 'working';
    row.startedAt = now;
  } else if (action === 'complete') {
    row.status = 'completed';
    row.completedAt = now;
  } else {
    row.assignedTo = 'manager';
    row.handedOffAt = now;
    row.status = 'pending';
  }
  data.smartTasks = rows;
}
