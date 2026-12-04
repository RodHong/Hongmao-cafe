'use strict';

// Each system has one card per view. Destinations stay unset until an isolated
// deployment and the exact capability scope have been approved.
const partnerSystems = [
  {
    id: 'operations',
    views: {
      staff: {
        title: '銷售作業',
        capabilities: ['新增銷售'],
        launchUrl: null,
        pending: '待提供獨立銷售入口及店員授權。'
      },
      manager: {
        title: '營運儀表板',
        capabilities: ['完整營運儀表板', '智慧庫存與叫貨'],
        launchUrl: null,
        pending: '待確認展示試算表隔離及管理權限。'
      }
    }
  },
  {
    id: 'scheduling',
    views: {
      staff: {
        title: '個人排班與薪資',
        capabilities: ['個人班表', '請假申請', '可上班時段維護', '個人薪資'],
        launchUrl: null,
        pending: '待確認本人資料隔離及員工登入。'
      },
      manager: {
        title: '排班管理系統',
        capabilities: ['排班管理系統'],
        launchUrl: null,
        pending: '待確認部署網址、展示資料及管理權限。'
      }
    }
  }
];

function renderPartnerSystems(panel, view) {
  const list = panel.querySelector('.partner-grid');
  list.replaceChildren();

  for (const system of partnerSystems) {
    const entry = system.views[view];
    const card = document.createElement('li');
    const heading = document.createElement('h3');
    const status = document.createElement('span');
    const capabilities = document.createElement('ul');
    const note = document.createElement('p');

    card.className = 'panel partner-card';
    card.dataset.system = system.id;
    heading.textContent = entry.title;
    status.className = 'tag';
    status.textContent = '待確認';
    capabilities.className = 'partner-capabilities';
    for (const capability of entry.capabilities) {
      const item = document.createElement('li');
      item.textContent = capability;
      capabilities.append(item);
    }
    note.className = 'muted';
    note.textContent = entry.pending;
    card.append(heading, status, capabilities, note);
    list.append(card);
  }
}
