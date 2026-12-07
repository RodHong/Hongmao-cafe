'use strict';

// Approved exhibit destinations are assigned only to the manager view.
const partnerSystems = [
  {
    id: 'operations',
    views: {
      staff: {
        title: '銷售作業',
        capabilities: ['新增銷售'],
        launchUrl: null,
        pending: '待提供店員專用的外部銷售展示入口。'
      },
      manager: {
        title: '營運儀表板',
        capabilities: ['完整營運儀表板', '智慧庫存與叫貨'],
        launchUrl: 'https://script.google.com/macros/s/AKfycbyrVMAKPjjebZxHYVAw1FEAVfyZhQrzrjlA-dmso-u0gX48VC3jeAJh3APVq5OJ55QrMg/exec'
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
        pending: '外部個人專用入口待提供，可先使用本機個人班表。'
      },
      manager: {
        title: '排班管理系統',
        capabilities: ['排班管理', '完整人事薪資管理'],
        launchUrl: 'https://script.google.com/macros/s/AKfycbxWzzK_0XHWInNX5M3Sp0Y2FQyeJRGw9Qz2KgzRhkYjU6w6OuDoZhaAyhaA4oCJa2zT/exec'
      }
    }
  }
];

function renderPartnerSystems(panel, view) {
  const list = panel.querySelector('.partner-grid');
  list.replaceChildren();
  if (!view) return;

  for (const system of partnerSystems) {
    const entry = system.views[view];
    const card = document.createElement('li');
    const heading = document.createElement('h3');
    const status = document.createElement('span');
    const capabilities = document.createElement('ul');

    card.className = 'panel partner-card';
    card.dataset.system = system.id;
    heading.textContent = entry.title;
    status.className = 'tag';
    status.textContent = entry.launchUrl ? '共用展示' : '待確認';
    capabilities.className = 'partner-capabilities';
    for (const capability of entry.capabilities) {
      const item = document.createElement('li');
      item.textContent = capability;
      capabilities.append(item);
    }
    card.append(heading, status, capabilities);
    if (entry.launchUrl) {
      const link = document.createElement('a');
      link.className = 'logout partner-launch';
      link.href = entry.launchUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = '開啟' + entry.title + '（新分頁）';
      card.append(link);
    } else {
      const note = document.createElement('p');
      note.className = 'muted';
      note.textContent = entry.pending;
      card.append(note);
    }
    list.append(card);
  }
}
