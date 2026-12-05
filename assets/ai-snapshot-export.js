'use strict';

for (const button of document.querySelectorAll('[data-snapshot-export]')) {
  button.addEventListener('click', () => {
    const scenario = demoStore.scenario()?.id ?? null;
    const allowed = button.dataset.snapshotExport === 'scenario'
      ? scenario !== null && !document.querySelector('#scenario-panel').hidden
      : account?.canManage && !managerPanel.hidden;
    if (!account || !allowed) return;

    const status = button.parentElement.querySelector('[data-snapshot-export-status]');
    try {
      const bytes = snapshotHandoff.encode(aiSnapshotProvider.readSummary(), managerPanel.hidden ? 'staff' : 'manager', scenario);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'hongmao-ai-snapshot-' + (scenario ?? 'free') + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      localStatus(status, '已匯出虛構營運快照，可於 30 分鐘內交由主持人匯入。');
    } catch (error) {
      localStatus(status, error instanceof snapshotHandoff.HandoffError ? error.message : '無法匯出展示快照。', true);
    }
  });
}
