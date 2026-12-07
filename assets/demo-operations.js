'use strict';

const demoMoney = new Intl.NumberFormat('zh-TW', { style: 'currency', currency: 'TWD', maximumFractionDigits: 0 });
const money = value => demoMoney.format(value);

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value != null) node.textContent = value;
  if (className) node.className = className;
  return node;
}

function localStatus(node, value, error = false) {
  node.textContent = value;
  node.hidden = !value;
  node.dataset.error = String(error);
}

function demoError(error) {
  return error instanceof DOMException ? '無法存取此瀏覽器的展示儲存空間。' : error.message;
}

function named(data, collection, id) {
  return data[collection].find(item => item.id === id)?.name ?? '未提供';
}

function record(data, collection, id) {
  const item = data[collection].find(row => row.id === id);
  if (!item) throw new Error('展示紀錄已變更，請重新開啟。');
  return item;
}

function inputField(label, options) {
  const wrapper = element('label', label);
  const input = element('input');
  Object.assign(input, options);
  wrapper.append(input);
  return wrapper;
}

function actionForm(label, fields, action, status, success) {
  const form = element('form', null, 'operation-form');
  const button = element('button', label, 'operation-button');
  button.type = 'submit';
  form.append(...fields, button);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    button.disabled = true;
    try {
      const values = new FormData(form);
      await action(values);
      localStatus(status, success);
    } catch (error) {
      localStatus(status, demoError(error), true);
    } finally {
      button.disabled = false;
    }
  });
  return form;
}

function addRow(list, title, state, id, details) {
  const row = element('details', null, 'operation-row');
  row.dataset.record = id;
  const summary = element('summary');
  summary.append(element('strong', title), element('span', state, 'tag'));
  row.append(summary, ...details);
  list.append(row);
  return row;
}

function buildPersonalRecords(container, type, profile, status) {
  const list = element('div', null, 'operation-list');
  if (type === 'personalSalary') {
    container.append(element('p', '依虛構班次及時薪估算的展示紀錄。', 'muted'), list);
    return () => {
      const data = demoStore.read();
      const employee = record(data, 'employees', profile.id);
      const shifts = data.shifts.filter(row => row.employeeId === profile.id);
      list.replaceChildren(element('p', '展示時薪 ' + money(employee.rate)));
      for (const row of shifts) {
        const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
        const hours = row.absent ? 0 : Math.max(0, minutes(row.end) - minutes(row.start)) / 60;
        addRow(list, row.date + ' · ' + row.start + '–' + row.end, row.absent ? '缺勤' : '已排班',
          row.id, [element('p', '展示班次估算 ' + money(employee.rate * hours))]);
      }
    };
  }
  const handover = type === 'handover';
  const key = handover ? 'v3Handover' : 'v3Leave';
  const fields = [
    ...(handover ? [] : [inputField('休假日期', { name: 'date', type: 'date', required: true })]),
    inputField(handover ? '交班事項' : '休假說明', { name: 'note', maxLength: 160, required: true })
  ];
  container.append(element('p', '紀錄只儲存於此瀏覽器。請使用虛構內容。', 'muted'),
    actionForm(handover ? '新增交班紀錄' : '送出展示申請', fields, async values => {
      const note = values.get('note').trim();
      if (!note) throw new Error('請輸入說明。');
      await demoStore.update(data => {
        data[key] ??= [];
        data[key].unshift({ id: crypto.randomUUID(), employee: profile.id,
          date: handover ? demoDate : values.get('date'), note });
      });
    }, status, handover ? '交班紀錄已新增。' : '已送出本機展示申請。'), list);
  return () => {
    const rows = (demoStore.read()[key] ?? []).filter(row => row.employee === profile.id);
    list.replaceChildren();
    for (const row of rows) addRow(list, row.date, handover ? '已記錄' : '等待確認', row.id, [element('p', row.note)]);
    if (!rows.length) list.append(element('p', '目前沒有紀錄。', 'muted'));
  };
}

function buildOperations(container, type, session, status) {
  if (['personalSalary', 'leave', 'handover'].includes(type)) {
    const redraw = buildPersonalRecords(container, type, session, status);
    redraw();
    return redraw;
  }
  const toolbar = element('div', null, 'operation-filters');
  const list = element('div', null, 'operation-list');
  container.replaceChildren(toolbar, list);
  const search = element('input');
  search.type = 'search';
  search.placeholder = '搜尋編號或顧客';
  search.setAttribute('aria-label', '搜尋訂單');
  const filter = element('select');
  filter.setAttribute('aria-label', '篩選狀態');
  for (const state of type === 'orders' ? ['全部', '待確認', '已確認', '已取貨'] : ['全部', '待處理', '已處理']) {
    filter.add(new Option(state, state));
  }
  if (type === 'orders') toolbar.append(search, filter);
  if (type === 'messages') toolbar.append(filter);
  toolbar.hidden = !toolbar.childElementCount;
  const form = (label, fields, change, success) => actionForm(
    label, fields, values => demoStore.update(data => change(data, values)), status, success
  );

  function render() {
    const open = new Set([...list.querySelectorAll(':scope > details[open]')].map(row => row.dataset.record));
    const focusedRow = document.activeElement?.closest('.operation-row')?.dataset.record;
    list.replaceChildren();
    let data;
    try {
      data = demoStore.read();
    } catch (error) {
      localStatus(status, demoError(error), true);
      if (type !== 'settings') return;
    }
    if (type === 'orders') {
      const q = search.value.trim().toLowerCase();
      const rows = data.orders.filter(order => order.date === demoDate &&
        (filter.value === '全部' || order.state === filter.value) &&
        [order.id, named(data, 'customers', order.customerId)].some(text => text.toLowerCase().includes(q)));
      for (const order of rows) {
        const next = order.state === '待確認' ? '已確認' : '已取貨';
        const row = addRow(list, order.id + ' · ' + named(data, 'customers', order.customerId), order.state, order.id, [
          element('p', '取貨 ' + order.pickup + ' · ' + money(orderTotal(order, 'price'))),
          ...order.lines.map(line => element('p', named(data, 'products', line.productId) + ' × ' + line.quantity))
        ]);
        if (order.state === '待確認' || order.state === '已確認') {
          row.append(form(next === '已確認' ? '確認訂單' : '完成取貨', [], latest => {
            const current = record(latest, 'orders', order.id);
            if (current.state !== order.state) throw new Error('訂單狀態已變更，請重新查看。');
            current.state = next;
            if (next === '已取貨') current.completedDate = demoDate;
          }, '展示訂單已更新為' + next + '。'));
        }
      }
    } else if (type === 'messages') {
      for (const message of data.messages.filter(item => filter.value === '全部' || item.state === filter.value)) {
        const reply = element('textarea');
        reply.name = 'reply';
        reply.required = true;
        reply.maxLength = 300;
        reply.value = message.reply;
        const label = element('label', '展示回覆（僅儲存）');
        label.append(reply);
        addRow(list, named(data, 'customers', message.customerId) + ' · ' + message.id, message.state, message.id, [
          element('p', message.text),
          form('儲存回覆並標記已處理', [label], (latest, values) => {
            const text = values.get('reply').trim();
            if (!text) throw new Error('請輸入展示回覆。');
            Object.assign(record(latest, 'messages', message.id), { reply: text, state: '已處理' });
          }, '展示回覆已儲存，沒有發送通知。')
        ]);
      }
    } else if (type === 'stock' || type === 'managerStock') {
      for (const item of data.inventory) {
        const product = record(data, 'products', item.id);
        const suggested = Math.max(0, item.target - item.quantity);
        const row = addRow(list, product.name, stockState(item), item.id, [
          element('p', '目前庫存 ' + item.quantity + ' ' + product.unit + ' · 安全庫存 ' + item.safety),
          element('p', item.reported ? '已回報展示異常' : '尚未回報異常')
        ]);
        if (type === 'stock') {
          row.append(form('模擬消耗', [inputField('消耗量', { name: 'quantity', type: 'number', min: 1, max: Math.max(1, item.quantity), value: 1, required: true })], (latest, values) => {
            const current = record(latest, 'inventory', item.id);
            const quantity = Number(values.get('quantity'));
            if (quantity > current.quantity) throw new Error('展示庫存不足，無法消耗。');
            current.quantity -= quantity;
          }, '展示庫存已更新。'));
          row.append(form('回報庫存異常', [], latest => {
            const current = record(latest, 'inventory', item.id);
            if (stockState(current) === '正常') throw new Error('此品項目前無庫存異常。');
            current.reported = true;
          }, '已儲存展示異常回報。'));
        } else {
          row.append(element('p', '目標庫存 ' + item.target + ' · 建議補貨 ' + suggested + ' ' + product.unit));
          row.append(form('儲存庫存設定', [
            inputField('目前庫存', { name: 'quantity', type: 'number', min: 0, max: 9999, value: item.quantity, required: true }),
            inputField('安全庫存', { name: 'safety', type: 'number', min: 0, max: item.target, value: item.safety, required: true })
          ], (latest, values) => {
            const current = record(latest, 'inventory', item.id);
            current.quantity = Number(values.get('quantity'));
            current.safety = Number(values.get('safety'));
            if (stockState(current) === '正常') current.reported = false;
          }, '展示庫存設定已儲存。'));
          if (suggested > 0) row.append(form('建立補貨申請', [], latest => {
            const current = record(latest, 'inventory', item.id);
            if (latest.replenishments.some(request => request.productId === item.id && request.state === '待處理')) {
              throw new Error('此品項已有待處理的展示補貨申請。');
            }
            const quantity = Math.max(0, current.target - current.quantity);
            if (!quantity) throw new Error('目前已達目標庫存。');
            latest.replenishments.push({ id: 'R' + (latest.replenishments.length + 1), productId: item.id, quantity, state: '待處理' });
          }, '已建立展示補貨申請，沒有向供應商下單。'));
        }
      }
      if (type === 'managerStock') {
        list.append(element('h3', '補貨申請'));
        if (!data.replenishments.length) list.append(element('p', '目前沒有展示補貨申請。'));
        for (const request of data.replenishments) {
          addRow(list, request.id + ' · ' + named(data, 'products', request.productId), request.state,
            request.id, [element('p', '申請數量 ' + request.quantity)]);
        }
      }
    } else if (type === 'shift' || type === 'payroll') {
      const manage = type === 'payroll';
      const shifts = manage ? data.shifts : data.shifts.filter(shift => shift.employeeId === session.id);
      if (manage) {
        const gaps = demoStaffing(data).filter(slot => slot.gap).map(slot => slot.time);
        list.append(element('p', gaps.length ? '尖峰人力不足：' + gaps.join('、') + '（每時段需 2 人）' : '尖峰時段皆達展示需求（每時段 2 人）。'));
      } else if (!shifts.length) {
        list.append(element('p', '目前沒有個人展示班表。'));
      }
      for (const shift of shifts) {
        const employee = record(data, 'employees', shift.employeeId);
        const row = addRow(list, employee.name + ' · ' + shift.date, shift.absent ? '缺勤' : '已排班', shift.id, [
          element('p', shift.start + '–' + shift.end)
        ]);
        if (manage) {
          row.append(element('p', '展示時薪 ' + money(employee.rate) + '，薪資結算待整合。'));
          row.append(form('儲存班表', [
            inputField('開始時間', { name: 'start', type: 'time', value: shift.start, required: true }),
            inputField('結束時間', { name: 'end', type: 'time', value: shift.end, required: true })
          ], (latest, values) => {
            const start = values.get('start');
            const end = values.get('end');
            if (end <= start) throw new Error('結束時間必須晚於開始時間。');
            Object.assign(record(latest, 'shifts', shift.id), { start, end });
          }, '展示班表已儲存。'));
          row.append(form(shift.absent ? '恢復出勤' : '模擬缺勤', [], latest => {
            const current = record(latest, 'shifts', shift.id);
            current.absent = !shift.absent;
          }, '展示出勤與人力缺口已更新。'));
        }
      }
    } else if (type === 'salary' && session.canManage) {
      list.append(element('p', '展示時薪及排班明細。實際薪資、扣繳與結算待整合。'));
      for (const employee of data.employees) {
        const shifts = data.shifts.filter(shift => shift.employeeId === employee.id);
        addRow(list, employee.name, '展示薪資', employee.id, [
          element('p', '展示時薪 ' + money(employee.rate)),
          ...shifts.map(shift => element('p', shift.date + ' · ' + shift.start + '–' + shift.end +
            (shift.absent ? ' · 缺勤' : ' · 已排班')))
        ]);
      }
    } else if (type === 'customers') {
      for (const customer of data.customers) {
        const orders = data.orders.filter(order => order.customerId === customer.id);
        const orderHistory = element('details');
        orderHistory.append(element('summary', '近七日訂單（' + orders.length + ' 筆）'));
        for (const order of orders.slice().reverse()) {
          orderHistory.append(element('p', order.date + ' · ' + order.id + ' · ' + order.state));
        }
        const messages = data.messages.filter(message => message.customerId === customer.id);
        const bookings = data.bookings.filter(booking => booking.customerId === customer.id);
        addRow(list, customer.name + ' · ' + customer.id, customer.followup, customer.id, [
          orderHistory,
          ...messages.map(message => element('p', '留言：' + message.text + '（' + message.state + '）')),
          ...bookings.map(booking => element('p', '預約：' + booking.preferred_date + ' ' + booking.preferred_period + ' · ' + booking.service_type + ' · ' + booking.booking_status)),
          form(customer.followup === '待跟進' ? '標記已跟進' : '標記待跟進', [], latest => {
            record(latest, 'customers', customer.id).followup = customer.followup === '待跟進' ? '已跟進' : '待跟進';
          }, '展示跟進狀態已更新。')
        ]);
      }
    } else if (type === 'settings') {
      list.append(element('p', '清除本瀏覽器的展示操作，恢復所有初始資料。'));
      list.append(actionForm('重置展示資料', [], async () => {
        if (!window.confirm('確定恢復初始展示資料？')) throw new Error('已取消重置。');
        await demoStore.reset();
      }, status, '已恢復初始展示資料。'));
    }

    if (!list.childElementCount) list.append(element('p', '沒有符合條件的展示資料。'));
    for (const row of list.querySelectorAll(':scope > details')) {
      row.open = open.has(row.dataset.record);
      if (row.dataset.record === focusedRow) row.querySelector('summary').focus({ preventScroll: true });
    }
  }
  search.addEventListener('input', render);
  filter.addEventListener('change', render);
  render();
  return render;
}
