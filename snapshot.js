// Read-only snapshot of every pod that existed before the tests, and a comparison.
const parts = id => ({ pod: `/api/projects/${id}`, members: `/api/projects/${id}/members?pageSize=100`, connectors: `/api/projects/${id}/connectors`, skills: `/api/projects/${id}/marketplace`, tools: `/api/projects/${id}/tools`, agents: `/api/projects/${id}/agents`, prompts: `/api/projects/${id}/prompts`, files: `/api/kb/files?scope=project&projectId=${id}`, memories: `/api/projects/${id}/memories?maxResults=100`, chats: `/api/conversations?projectId=${id}` });
const canon = v => Array.isArray(v) ? v.map(canon).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
exports.list = async g => (await g.getJson('/api/projects')).map(x => ({ id: x.project.id, name: x.project.name }));
exports.take = async (g, ids) => {
  const out = {};
  const entries = Object.fromEntries((await g.getJson('/api/projects')).map(x => [x.project.id, x]));
  for (const id of ids) {
    out[id] = { listEntry: canon(entries[id] ?? 'MISSING') };
    await Promise.all(Object.entries(parts(id)).map(async ([k, p]) => { out[id][k] = canon(await g.getJson(p).catch(e => 'ERROR ' + (e.status || e.message))); }));
  }
  return out;
};
const walk = (a, b, p, o) => { if (JSON.stringify(a) === JSON.stringify(b)) return; if (a && b && typeof a === 'object' && typeof b === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(a[k], b[k], p + '.' + k, o); } else o.push(p); };
exports.diff = (a, b) => { const o = []; walk(a, b, '', o); return o; };
