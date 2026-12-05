export const v2ProjectRef = 'fmaucoicgolaiwojdiiz';
export const v2ProjectOrigin = 'https://' + v2ProjectRef + '.supabase.co';

export function approvedHostedProject(origin, deploymentId) {
  if (origin !== v2ProjectOrigin || typeof deploymentId !== 'string') return false;
  const [project, functionId, version, extra] = deploymentId.split('_');
  return project === v2ProjectRef && Boolean(functionId) && /^[0-9]+$/.test(version ?? '') && extra === undefined;
}

export function dedicatedDatabaseUrl(value, projectRef) {
  if (typeof projectRef !== 'string' || !/^[a-z0-9]+$/.test(projectRef)) return null;
  try {
    const url = new URL(value);
    const user = decodeURIComponent(url.username);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
        !url.password || url.pathname !== '/postgres' || url.search || url.hash) return null;
    const direct = url.hostname === 'db.' + projectRef + '.supabase.co' &&
      url.port === '5432' && user === 'hongmao_v2_ai_runtime';
    const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) &&
      url.port === '6543' && user === 'hongmao_v2_ai_runtime.' + projectRef;
    return direct || pooler ? url.href : null;
  } catch {
    return null;
  }
}
