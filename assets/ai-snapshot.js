'use strict';

const aiSources = {
  local: { source: 'local-demo', state: 'available', label: '本機展示資料' },
  operations: { source: 'sheets-operations', state: 'unavailable', label: 'Google Sheets 營運' },
  workforce: { source: 'sheets-workforce', state: 'unavailable', label: 'Google Sheets 排班' },
  service: { source: 'supabase-service', state: 'unavailable', label: 'Supabase 售後' },
  customer: { source: 'customer-workflows', state: 'unavailable', label: '客戶端訂單與預約' },
  marketing: { source: 'marketing-automation', state: 'unavailable', label: '行銷自動化' }
};

function countStates(rows, field) {
  const counts = Object.create(null);
  for (const row of rows) counts[row[field]] = (counts[row[field]] ?? 0) + 1;
  return counts;
}

const aiSnapshotProvider = {
  readSummary() {
    const { data, updatedAt } = demoStore.readWithMetadata();
    const today = demoStatistics(data).at(-1);
    const missingData = Object.values(aiSources).filter(source => source.state === 'unavailable').map(source => source.label);
    if (!updatedAt) missingData.push('本機來源更新時間（初始或舊版資料）');
    if (today.average === null) missingData.push('平均客單價（無已取貨訂單）');
    const label = id => named(data, 'products', id);
    return {
      source: aiSources.local.source,
      sourceUpdatedAt: updatedAt,
      capturedAt: new Date().toISOString(),
      displayDate: demoDate,
      period: { startDate: demoDate, endDate: demoDate, timeZone: 'Asia/Taipei' },
      sources: Object.values(aiSources).map(({ source, state }) => ({ source, state })),
      definitions: {
        orders: '當日建立且未取消',
        revenue: '以完成取貨日認列，同筆只認列一次，幣別 TWD',
        profit: '已取貨營收減去同批訂單明細的商品成本',
        average: '已取貨營收除以同日已取貨筆數，無已取貨時為 null',
        workforce: '以展示日尖峰時段逐時點比較未缺勤班次及展示需求',
        appointments: '目前本機預約清單全量，含未來預約',
        service: '目前本機維修與保養清單全量'
      },
      sales: {
        revenue: today.revenue, cost: today.cost, profit: today.profit,
        orderCount: today.orders, pickedUpCount: today.completed,
        averageOrderValue: today.average,
        orderStates: countStates(data.orders.filter(order => order.date === demoDate), 'state')
      },
      inventory: {
        alertCount: today.stock,
        items: data.inventory.map(item => ({
          product: label(item.id), quantity: item.quantity, safety: item.safety,
          target: item.target, status: stockState(item)
        })),
        replenishments: data.replenishments.map(request => ({
          product: label(request.productId), quantity: request.quantity, status: request.state
        }))
      },
      workforce: {
        shiftCount: data.shifts.filter(shift => shift.date === demoDate).length,
        absentCount: data.shifts.filter(shift => shift.date === demoDate && shift.absent).length,
        slots: demoStaffing(data)
      },
      customerService: {
        pendingMessages: data.messages.filter(message => message.state === '待處理').length,
        appointments: countStates(data.bookings, 'booking_status'),
        repairs: countStates(data.repairs, 'booking_status'),
        maintenanceDue: data.maintenance.filter(item => item.is_due).length,
        maintenanceCount: data.maintenance.length
      },
      missingData,
      limitations: [
        '本機虛構展示資料，無跨裝置同步。',
        '資料區間以展示營業日為準；售後與預約為本機清單全量，未限定在該日。'
      ]
    };
  }
};
