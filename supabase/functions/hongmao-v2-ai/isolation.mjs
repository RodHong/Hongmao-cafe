// Check names only. A hosted runtime with these ambient credentials is not isolated.
export const privilegedEnvironmentNames = [
  'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS', 'SUPABASE_DB_URL',
  'SUPABASE_JWT_SECRET', 'JWT_SECRET'
];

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
