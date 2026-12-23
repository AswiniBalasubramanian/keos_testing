// Deletes recorded test pods only. Requests go through the page, so the guard checks each one.
const G = require('./guard');
module.exports = async (g, run) => {
  const left = [];
  if (!g.page.url().startsWith(G.BASE)) await g.page.goto(G.BASE + '/pods');
  for (const p of G.ledger().filter(p => !p.deleted && (run === undefined || p.run === run))) {
    const gone = async () => { try { await g.liveName(p.id); return false; } catch (e) { return e.status === 404 || e.status === 410 || (!(await g.getJson('/api/projects')).some(x => x.project.id === p.id) && e.status === 403); } };
    let note = '';
    if (!(await gone())) note = await g.page.evaluate(async ([id, h]) => { try { const r = await fetch('/api/projects/' + id, { method: 'DELETE', headers: h }); return r.status + ' ' + (await r.text()).slice(0, 200); } catch (e) { return String(e); } }, [p.id, g.headers()]);
    if (await gone()) G.addEvent({ id: p.id, deleted: true, deletedAt: new Date().toISOString() });
    else left.push({ ...p, note });
  }
  // Recorded chats: pod chats go with their pod; personal chats are deleted by recorded ID.
  for (const x of G.chats().filter(x => !x.deleted && (run === undefined || x.run === run))) {
    const gone = () => g.getJson('/api/conversations/' + x.id).then(() => false, e => e.status === 404 || e.status === 410);
    let note = '';
    if (!(await gone())) note = await g.page.evaluate(async ([id, h]) => { try { const r = await fetch('/api/conversations/' + id, { method: 'DELETE', headers: h }); return r.status + ' ' + (await r.text()).slice(0, 200); } catch (e) { return String(e); } }, [x.id, g.headers()]);
    if (await gone()) G.addChat({ id: x.id, deleted: true, deletedAt: new Date().toISOString() }); else left.push({ chat: x.id, note });
  }
  return left;
};
