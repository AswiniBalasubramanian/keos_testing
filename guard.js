// SECRET SCRUB: login details must never reach any output, including crash messages.
const scrub = t => String(t).replace(/eyJ[\w-]+(\.[\w-]*){0,2}/g, '(hidden)').replace(/((?:authorization|cookie|x-user-id|x-organization-id)["']?\s*:\s*)[^\n]*/gi, '$1(hidden)').replace(/((?:session|access|refresh|auth)_?token["']?\s*[=:]\s*)[^\s;,}]+/gi, '$1(hidden)');
for (const st of [process.stdout, process.stderr]) { const w = st.write.bind(st); st.write = (c, ...a) => w(typeof c === 'string' ? scrub(c) : scrub(Buffer.from(c).toString()), ...a); }
const die = e => { console.error('STOPPED:', scrub(String(e && e.message || e).split('\n')[0])); process.exit(1); };
process.on('uncaughtException', die); process.on('unhandledRejection', die);
// Default-deny write guard for KEOS test runs. Pods are matched by recorded ID, never by name alone.
const fs = require('fs'), path = require('path');
const { chromium } = require('@playwright/test');
const HOST = 'keos.kaartech.com', BASE = 'https://' + HOST;
const LEDGER = path.join(__dirname, 'created-pods.jsonl');     // pods created by the tests
const PROTECTED = path.join(__dirname, 'protected-pods.json'); // pods that existed before; never touch
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CHATS = path.join(__dirname, 'created-chats.jsonl');   // chats created by the tests
const read = f => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
const save = (f, v) => { fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 2)); fs.renameSync(f + '.tmp', f); };
const addEvent = e => fs.appendFileSync(LEDGER, JSON.stringify(e) + '\n');
const ledger = () => { const m = new Map(); if (fs.existsSync(LEDGER)) for (const l of fs.readFileSync(LEDGER, 'utf8').split('\n').filter(Boolean)) { const e = JSON.parse(l); m.set(e.id, { ...m.get(e.id), ...e }); } return [...m.values()]; };
const MSGS = path.join(__dirname, 'chat-messages.jsonl'); // one line per message sent; hard cap below
const MSG_CAP = 79, msgCount = () => fs.existsSync(MSGS) ? fs.readFileSync(MSGS, 'utf8').split('\n').filter(Boolean).length : 0;
const chats = () => { const m = new Map(); if (fs.existsSync(CHATS)) for (const l of fs.readFileSync(CHATS, 'utf8').split('\n').filter(Boolean)) { const e = JSON.parse(l); m.set(e.id, { ...m.get(e.id), ...e }); } return [...m.values()]; };
const addChat = e => fs.appendFileSync(CHATS, JSON.stringify(e) + '\n');
const CREATE_NAMES = { normal: /^AUTO-TEST-\d+$/, special: /^AUTO-TEST-3 [\s\S]+$/, spaces: /^ *AUTO-TEST-3 [\s\S]*$/, letterCase: /^AUTO-TEST-(case|CASE)$/ };

// Pure decision. liveName(id) asks KEOS for the current name of that pod ID.
async function decide({ method, url, body }, { recorded, prot, liveName, allowCreate, nameRule = 'normal', spaced = [], chatIds = [], chatOn = false, sent = 0, personalOn = false, personalId = null }) {
  const no = why => ({ ok: false, why });
  let u; try { u = new URL(url); } catch { return no('bad address'); }
  if (u.protocol !== 'https:' || u.hostname !== HOST) return no('not KEOS');
  if (!Array.isArray(prot) || !prot.length) return no('no protected list');
  if (u.pathname.startsWith('/api/conversations') && method !== 'DELETE') { if (!chatOn) return no('chat is switched off'); if (sent >= MSG_CAP) return no('message cap reached'); }
  const text = (url + '\n' + (body || '')).toLowerCase();
  if (prot.some(id => text.includes(id.toLowerCase()))) return no('mentions a protected pod');
  const podOk = async id => { if (!recorded.includes(id)) return 'pod not on recorded list'; let n; try { n = await liveName(id); } catch { return 'could not confirm pod name'; } return typeof n === 'string' && (spaced.includes(id) ? n.trimStart() : n).startsWith('AUTO-TEST-') ? null : 'live name is not AUTO-TEST-'; };
  if (method === 'POST' && u.pathname === '/api/conversations' && !u.search) {
    let b; try { b = JSON.parse(body); } catch { return no('unreadable body'); }
    const sc = b.initialMessage && b.initialMessage.scope;
    if (sc === 'personal' && personalOn) return b.projectId && b.projectId !== personalId ? no('personal chat names a pod') : { ok: true, chat: true, pod: null };
    if (sc !== undefined && sc !== 'project') return no('chat scope is not a pod');
    const bad = await podOk(b.projectId); return bad ? no(bad) : { ok: true, chat: true, pod: b.projectId };
  }
  const cm = u.pathname.match(new RegExp(`^/api/conversations/(${UUID})(/[\\w/.-]*)?$`));
  if (cm) {
    if (!chatIds.includes(cm[1])) return no('chat not on recorded list');
    if (/share|publish|member/i.test(cm[2] || '')) return no('sharing is not allowed');
    let b = null; try { b = JSON.parse(body); } catch {}
    if (b && b.projectId && !recorded.includes(b.projectId)) return no('chat request names another pod');
    if (b && b.scope !== undefined && b.scope !== 'project') return no('chat scope is not a pod');
    return { ok: true, id: cm[1] };
  }
  const sm = u.pathname.match(new RegExp(`^/api/projects/(${UUID})/([a-z-]+)(/[\\w/.:-]*)?$`));
  if (sm) {
    if (!['marketplace', 'skills', 'connectors', 'tools', 'memories', 'agents', 'prompts'].includes(sm[2])) return no('not an allowed part of a pod: ' + sm[2]);
    const bad = await podOk(sm[1]); return bad ? no(bad) : { ok: true, id: sm[1] };
  }
  if (method === 'POST' && u.pathname.startsWith('/api/kb/')) {
    const ids = [...new Set((text.match(new RegExp('projectid[^0-9a-f]{1,40}(' + UUID + ')', 'g')) || []).map(x => x.slice(-36)))];
    if (ids.length !== 1) return no('file request does not name exactly one pod');
    const bad = await podOk(ids[0]); return bad ? no(bad) : { ok: true, id: ids[0] };
  }
  if (u.search) return no('unexpected query');
  if (method === 'POST' && u.pathname === '/api/projects') {
    if (!allowCreate) return no('creating is switched off');
    let b; try { b = JSON.parse(body); } catch { return no('unreadable body'); }
    if (typeof b.name !== 'string' || !CREATE_NAMES[nameRule]?.test(b.name)) return no('create name breaks the ' + nameRule + ' rule');
    if (b.id !== undefined) return no('create request carries an ID');
    return { ok: true, create: true, name: b.name };
  }
  const m = u.pathname.match(new RegExp(`^/api/projects/(${UUID})$`));
  if (m && ['PUT', 'PATCH', 'DELETE'].includes(method)) {
    const id = m[1];
    if (prot.includes(id)) return no('one of the protected pods');
    if (!recorded.includes(id)) return no('ID not on recorded list');
    if (method !== 'DELETE') {
      let b; try { b = JSON.parse(body); } catch { return no('unreadable edit'); }
      if (!b || typeof b !== 'object' || Array.isArray(b)) return no('unreadable edit');
      const extra = Object.keys(b).filter(k => !['name', 'description', 'icon', 'marketplaceItemIds'].includes(k));
      if (extra.length) return no('edit touches other fields: ' + extra);
      if ('name' in b && (typeof b.name !== 'string' || !b.name.startsWith('AUTO-TEST-'))) return no('rename drops AUTO-TEST-');
    }
    let n; try { n = await liveName(id); } catch { return no('could not confirm name'); }
    if (typeof n !== 'string' || !(spaced.includes(id) ? n.trimStart() : n).startsWith('AUTO-TEST-')) return no('live name is not AUTO-TEST-');
    return { ok: true, id };
  }
  return no('no rule allows it');
}

// Outgoing live-connection frames. Replies are let in; a frame goes out only if it is a bare keep-alive/sign-in,
// or if every ID in it is a recorded chat or pod and it names at least one recorded chat.
function decideFrame(text, { chatIds, podIds, prot, known = [], bound = null, personal = false }) {
  const no = why => ({ ok: false, why });
  if (typeof text !== 'string' || !Array.isArray(prot) || !prot.length) return no('unreadable frame');
  const ids = [...new Set(text.toLowerCase().match(new RegExp(UUID, 'g')) || [])];
  if (ids.some(i => prot.includes(i))) return no('mentions a protected pod');
  let j; try { j = JSON.parse(text); } catch { return /^(ping|pong)$/.test(text) ? { ok: true } : no('not JSON'); }
  const kind = String(j.type || j.event || j.action || '');
  if (/^(ping|pong|heartbeat|auth|authenticate)$/i.test(kind) && Object.keys(j).length <= 3) return { ok: true, kind };
  // bound = the one recorded chat named in this connection's own address
  if (!ids.some(i => chatIds.includes(i)) && !(bound && chatIds.includes(bound) && /^agent:/.test(kind))) return no('no recorded chat in frame: ' + kind);
  const sc = (j.data || j).scope; if (sc !== undefined && sc !== (personal ? 'personal' : 'project')) return no('scope does not match the recorded chat: ' + sc);
  if (ids.some(i => !chatIds.includes(i) && !podIds.includes(i) && !known.includes(i))) return no('unknown ID in frame: ' + kind);
  return { ok: true, kind, chat: true };
}

let personalId = null; // the account's own personal workspace; used only to start personal chats
async function start({ allowCreate = false, blockAll = false, run = '' } = {}) {
  const state = { nameRule: 'normal', offline: false, chatOn: false, personalOn: false };
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ storageState: path.join(__dirname, '..', 'auth.json'), viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const log = [];
  let headers = null; // auth headers of the app's own reads, reused for the guard's read-only lookups
  const getJson = async p => {
    const r = await ctx.request.get(BASE + p, { headers: headers || {} });
    if (!r.ok()) throw Object.assign(new Error(`GET ${p} -> ${r.status()}`), { status: r.status() });
    return r.json();
  };
  const liveName = async id => { const j = await getJson('/api/projects/' + id); const p = j.project || j; if (p.id !== id) throw new Error('ID mismatch'); return p.name; };
  ctx.on('response', async r => { if (new URL(r.url()).hostname !== HOST || new URL(r.url()).pathname !== '/api/projects/workspace' || r.request().method() !== 'GET') return; try { const j = await r.json(); const p = j.project || j; if (p.tag === 'workspace' && p.description === 'Personal workspace' && !read(PROTECTED).includes(p.id)) personalId = p.id; } catch {} });
  await ctx.routeWebSocket(/.*/, ws => {
    const u = new URL(ws.url());
    if (!state.chatOn || u.hostname !== HOST || u.pathname !== '/ws') { log.push('BLOCKED websocket ' + u.host); return ws.close(); }
    const inUrl = [...new Set((ws.url().toLowerCase().match(new RegExp(UUID, 'g')) || []))].filter(i => !ledger().some(p => p.id === i));
    const rec = inUrl.length === 1 ? chats().find(c => c.id === inUrl[0]) : null;
    console.log('LIVE', u.pathname, [...u.searchParams.keys()].join(','), rec ? 'bound to recorded chat' : 'not bound');
    const server = ws.connectToServer(); const known = new Set();
    server.onMessage(m => { if (state.wsIn) state.wsIn(m); if (typeof m === 'string') for (const x of m.toLowerCase().match(new RegExp(UUID, 'g')) || []) known.add(x); ws.send(m); });
    ws.onMessage(m => {
      const f = decideFrame(m, { chatIds: chats().map(c => c.id), podIds: ledger().map(p => p.id), prot: read(PROTECTED), known: [...known], bound: rec && rec.id, personal: !!(rec && !rec.pod) });
      const shape = (() => { try { const j = JSON.parse(m); return JSON.stringify(j, (k, v) => /token|auth/i.test(k) && typeof v === 'string' ? '(hidden)' : v).slice(0, 300); } catch { return '(not JSON)'; } })();
      const line = `${f.ok ? 'FRAME OUT' : 'FRAME BLOCKED (' + f.why + ')'} ${shape}`; if (!/"(ping|pong|heartbeat)"/.test(shape)) { log.push(line); console.log(line); }
      if (f.ok && f.chat && /send|message|edit|regenerate|retry|resend/i.test(f.kind)) { if (msgCount() >= MSG_CAP) return; fs.appendFileSync(MSGS, JSON.stringify({ at: new Date().toISOString(), run, path: 'ws ' + f.kind }) + '\n'); }
      if (f.ok) server.send(m);
    });
  });
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method();
    if (state.offline) { if (method !== 'GET' && u.hostname === HOST) { log.push('OFFLINE ' + method + ' ' + u.pathname); console.log('OFFLINE', method, u.pathname); } return r.abort('internetdisconnected').catch(() => {}); }
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      const a = q.headers();
      if (u.hostname === HOST && u.pathname.startsWith('/api/')) {
        headers = headers || {}; for (const k of Object.keys(a)) if (k === 'authorization' || k.startsWith('x-')) headers[k] = a[k];
      }
      return r.continue().catch(() => {});
    }
    let d;
    try { d = blockAll ? { ok: false, why: 'all writes off' } : await decide({ method, url: q.url(), body: q.postDataBuffer()?.toString('latin1') === undefined ? null : q.postDataBuffer().toString('utf8') }, { recorded: ledger().map(p => p.id), prot: read(PROTECTED), liveName, allowCreate, chatIds: chats().map(c => c.id), chatOn: state.chatOn, personalOn: state.personalOn, personalId, sent: msgCount(), nameRule: state.nameRule, spaced: ledger().filter(p => p.spaces).map(p => p.id) }); }
    catch (e) { d = { ok: false, why: 'guard error' }; }
    const line = `${d.ok ? 'ALLOWED' : 'BLOCKED'} ${method} ${u.hostname === HOST ? '' : u.hostname}${u.pathname} (${d.why || d.name || d.id})`;
    log.push(line); console.log(line);
    if (!d.ok) { if (u.hostname === HOST) console.log('  body:', (q.postData() || '').slice(0, 1500)); return r.abort().catch(() => {}); }
    if (method === 'POST' && u.pathname.startsWith('/api/conversations')) fs.appendFileSync(MSGS, JSON.stringify({ at: new Date().toISOString(), run, path: u.pathname }) + '\n');
    if (d.chat) {
      const res = await r.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 120000 }), text = await res.text(); let id;
      try { const j = JSON.parse(text); id = (j.conversation || j).id; } catch {}
      if (res.ok() && new RegExp(`^${UUID}$`).test(id || '')) { addChat({ id, pod: d.pod, run, createdAt: new Date().toISOString(), deleted: false }); console.log('  RECORDED CHAT', id); }
      else console.log('  CHAT NOT RECORDED', res.status(), text.slice(0, 300));
      return r.fulfill({ response: res, body: text });
    }
    if (!d.create) { console.log('  body:', (q.postData() || '').slice(0, 400)); return r.continue(); }
    // Record the ID before the page even sees the reply.
    const res = await r.fetch({ maxRetries: 0, maxRedirects: 0 });
    const text = await res.text(); let id;
    try { const j = JSON.parse(text); id = (j.project || j).id; } catch {}
    if (res.ok() && new RegExp(`^${UUID}$`).test(id || '')) { addEvent({ id, name: d.name, run, spaces: state.nameRule === 'spaces', createdAt: new Date().toISOString(), deleted: false }); console.log('  RECORDED', d.name, id); }
    else console.log('  NOT RECORDED: status', res.status(), text.slice(0, 300));
    return r.fulfill({ response: res, body: text });
  });
  const page = await ctx.newPage();
  page.on('dialog', async x => { const l = `NATIVE DIALOG ${x.type()}: ${x.message()}`; log.push(l); console.log(l); await (x.type() === 'beforeunload' && !state.stay ? x.accept() : x.dismiss()); });
  return { state, browser, ctx, page, log, getJson, liveName, headers: () => headers || {} };
}
module.exports = { decide, decideFrame, start, ledger, addEvent, chats, addChat, msgCount, read, save, LEDGER, PROTECTED, BASE };
