'use strict';

const snapshotChannel = Object.freeze({
  exhibition: 'https://hongmao-v2-exhibition.pages.dev',
  cockpit: 'https://hongmao-ai-cockpit.pages.dev',
  windowName: 'hongmao-v2-ai-snapshot-cockpit',
  timeout: 12000,
  embedded: window.parent !== window,
  packet(step, id, fields = {}) {
    return { channel: 'hongmao-v2-snapshot-v1', step, id, ...fields };
  },
  validId(value) {
    return typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
  },
  matches(packet, step, fields = []) {
    return packet !== null && typeof packet === 'object' && !Array.isArray(packet) &&
      Object.keys(packet).length === 3 + fields.length &&
      ['channel', 'step', 'id', ...fields].every(key => Object.hasOwn(packet, key)) &&
      packet.channel === 'hongmao-v2-snapshot-v1' && packet.step === step && this.validId(packet.id);
  }
});
