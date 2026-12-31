// Splits a link such as postgresql://user:password@host:5432/name into its parts.
const plain = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
export function readLink(text) {
  // The password may itself contain @ or :, so the address starts after the last @.
  const m = text.trim().match(/^(postgres(?:ql)?|mysql):\/\/([^:@/]+)(?::(.*))?@([^@/:?]+)(?::(\d+))?\/([^/?]+)/i);
  if (!m) return null;
  const password = /^\[.*\]$/.test(m[3] ?? '') ? '' : plain(m[3] ?? ''); // [YOUR-PASSWORD] is only a placeholder
  return { type: /^mysql/i.test(m[1]) ? 'mysql' : 'postgres', user: plain(m[2]), password, host: m[4], port: m[5] ?? '', database: plain(m[6]) };
}
