// Run after building ui/dist and serving it on 127.0.0.1:5199.
// Uses an isolated Edge profile and the browser's CDP; never touches live sessions.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const port = 9400 + Math.floor(Math.random() * 500);
const profile = await mkdtemp(join(tmpdir(), 'jarwo-ui-check-'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--disable-gpu', '--no-first-run', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let socket;
try {
  let targets;
  for (let i = 0; i < 60; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); break; } catch { await sleep(150); }
  }
  assert.ok(targets, 'Edge CDP did not start');
  socket = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  const pending = new Map();
  let seq = 0;
  socket.onmessage = e => { const m = JSON.parse(e.data); if (m.method === 'Page.javascriptDialogOpening') void send('Page.handleJavaScriptDialog', { accept: true }); const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(m.error) : p.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
  const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value; };
  const click = async text => {
    for (let i = 0; i < 45; i++) {
      const found = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)} && b.getClientRects().length); if (!b || b.disabled) return false; b.click(); return true; })()`);
      if (found) { await sleep(180); return; }
      await sleep(120);
    }
    throw new Error(`Missing enabled button: ${text}\n${await evaluate('document.body.innerText')}`);
  };
  const rail = async title => {
    for (let i = 0; i < 60 && !(await evaluate(`Boolean(document.querySelector('button[title="${title}"]'))`)); i++) await sleep(150);
    await evaluate(`document.querySelector('button[title="${title}"]').click()`);
    await sleep(250);
  };
  // Screenshots go to SHOTS_DIR when set (e.g. a temp folder), else design/poc-mockups.
  const shots = process.env.SHOTS_DIR || 'design/poc-mockups';
  const screenshot = async name => { const r = await send('Page.captureScreenshot', { format: 'png' }); await writeFile(resolve(shots, name), Buffer.from(r.data, 'base64')); };
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 820, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await send('Page.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:5199/terminal.html' });
  await sleep(1300);
  await rail('Spec');
  await evaluate(`document.querySelector('button[title="Blueprint baru"]').click()`);
  assert.ok(await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Mulai interview').disabled`), 'Platform must be explicitly selected');
  await evaluate(`(() => { const title = document.querySelector('.sp-name'); title.value = 'Smoke Desktop'; title.dispatchEvent(new Event('input')); const description = document.querySelector('.sp-new textarea'); description.value = 'Small desktop task app for a browser smoke test only.'; description.dispatchEvent(new Event('input')); const platform = document.querySelector('.sp-platform'); platform.value = 'web-desktop'; platform.dispatchEvent(new Event('change')); })()`);
  await screenshot('spec-platform-hasil.png');
  await click('Mulai interview');
  assert.ok(await evaluate(`document.querySelector('.sp-right').textContent.includes('Web desktop')`), 'Selected platform must be retained');
  assert.ok(await evaluate(`document.querySelector('.sp-wait').textContent.includes('pembaruan')`), 'Spec should describe its workflow, rather than infer no-output as a stopped agent');
  await evaluate(`document.querySelector('button[title="Hapus blueprint Smoke Desktop"]').click()`);
  await sleep(450);
  assert.equal(await evaluate(`Boolean(document.querySelector('button[title="Hapus blueprint Smoke Desktop"]'))`), false, 'Deleted blueprint must leave the sidebar');
  await evaluate(`document.querySelector('.sp-right .r').textContent = 'Penjelasan dokumen yang sangat panjang '.repeat(12)`);
  assert.ok(await evaluate(`(() => { const panel = document.querySelector('.sp-right'); const note = panel.querySelector('.r'); return note.getBoundingClientRect().right <= panel.getBoundingClientRect().right && panel.scrollWidth <= panel.clientWidth; })()`), 'Document notes must wrap within the right panel');
  await screenshot('spec-panel-hasil.png');
  await click('Lanjut'); await sleep(1100);
  await click('Lanjut'); await sleep(1100);
  await rail('Pipeline');
  await screenshot('pipeline-spec-review-hasil.png');
  await click('Workflow');
  assert.equal(await evaluate(`document.querySelector('.flow-node[aria-current="step"]').dataset.node`), 'blueprint', 'The graph tracks the blueprint before any issues exist');
  await click('Spec & Review');
  await click('Buka review PRD');
  await click('Siapkan voting AI');
  await click('Mulai voting AI');
  await sleep(1800);
  await screenshot('pipeline-revisi-hasil.png');
  await click('Minta revisi');
  assert.ok(await evaluate(`document.querySelector('[role="alert"]').textContent.includes('catatan')`), 'Empty revision must not be sent');
  assert.ok(await evaluate(`(() => { const select = document.querySelector('.flow-columns aside select'); return select.selectedOptions[0].textContent.includes('my-app') && [...select.options].filter(o => o.value).every(o => o.textContent.includes('#') && o.textContent.includes(' · ')); })()`), 'Agent choices must identify workspace and session');
  await evaluate(`(() => { const notes = document.querySelector('.flow-columns aside textarea'); notes.value = 'Perjelas perilaku validasi dan kondisi kosong di PRD.'; notes.dispatchEvent(new Event('input')); })()`);
  await click('Minta revisi');
  assert.ok(await evaluate(`document.querySelector('.flow-columns aside').textContent.includes('Revisi terkirim')`), 'Request revision must also deliver it and show confirmation');
  await screenshot('pipeline-revisi-terkirim.png');
  await click('Setujui PRD');
  assert.ok(await evaluate(`document.querySelector('[aria-current="step"]').textContent.includes('Review alur')`), 'PRD approval must advance to flow review');
  await click('Setujui alur');
  assert.ok(await evaluate(`document.querySelector('[aria-current="step"]').textContent.includes('Review UI')`), 'Flow approval must advance to UI review');
  // The target platform is a row of radio tiles (review/review-ui.ts PLATFORMS); the second is Web desktop.
  await evaluate(`document.querySelectorAll('.flow-page .pu-plat-tile')[1].click()`);
  await click('Minta agen membuat desain');
  assert.equal(await evaluate(`document.querySelector('.win').dataset.view`), 'desain', 'Design request must open the canvas');
  await rail('Pipeline');
  // The design the agent was asked for is linked to the blueprint already: no "use this design" step.
  await click('Setujui UI');
  assert.ok(await evaluate(`document.querySelector('[aria-current="step"]').textContent.includes('Issue Generator')`), 'UI approval must advance to issue generator');
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.flow-nav button')].map(b => b.textContent)`), ['Spec & Review', 'Pekerjaan', 'Workflow']);
  // Orkestrasi agen, a page of its own: semi-automatic by default; Manual here, so the board waits for the owner.
  await rail('Orkestrasi');
  await sleep(500);
  assert.equal(await evaluate(`document.querySelector('.orch-mode[data-mode="semi"]').getAttribute('aria-checked')`), 'true', 'Semi-automatic is the default mode');
  await evaluate(`document.querySelector('.orch-mode[data-mode="manual"]').click()`);
  await sleep(800);
  assert.ok(await evaluate(`(document.querySelector('.orch-saved')?.textContent ?? '').includes('tersimpan')`), 'A mode is saved as it is picked');
  await screenshot('orkestrasi-hasil.png');
  await rail('Pipeline');
  await click('Spec & Review');
  assert.ok(await evaluate(`document.querySelector('.flow-overview-progress').textContent.includes('Issue Generator')`), 'The overview shows the next stage without another navigation row');
  await click('Siapkan issue');
  await click('Buat issue'); await sleep(1400);
  await click('Buka Kanban');
  await click('Tabel');
  assert.equal(await evaluate(`document.querySelectorAll('.flow-issues-table [data-work-card]').length`), 3);
  await evaluate(`(() => { const search = document.querySelector('.board-toolbar input'); search.value = 'ISS-002'; search.dispatchEvent(new Event('input')); })()`);
  await click('Timeline');
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.flow-issues-table [data-work-card]')].map(b => b.dataset.workCard)`), ['ISS-002'], 'Views share search and issue IDs');
  assert.ok(await evaluate(`parseFloat(document.querySelector('.flow-timeline-bar').style.left) > 0`), 'Filtering keeps the dependency offset');
  await evaluate(`(() => { const search = document.querySelector('.board-toolbar input'); search.value = ''; search.dispatchEvent(new Event('input')); })()`);
  await screenshot('pipeline-timeline-hasil.png');
  await click('Kanban');
  // Use the same DataTransfer across native drag events, then verify backend redraw.
  const drag = async (id, status) => {
    await evaluate(`(() => { const row = document.querySelector('.flow-card[data-card-id="${id}"]'); const lane = document.querySelector('.flow-lane[data-status="${status}"]'); const dataTransfer = new DataTransfer(); row.dispatchEvent(new DragEvent('dragstart', { bubbles:true, cancelable:true, dataTransfer })); lane.dispatchEvent(new DragEvent('dragover', { bubbles:true, cancelable:true, dataTransfer })); lane.dispatchEvent(new DragEvent('drop', { bubbles:true, cancelable:true, dataTransfer })); row.dispatchEvent(new DragEvent('dragend', { bubbles:true, dataTransfer })); })()`);
    await sleep(300);
  };
  const laneOf = id => evaluate(`document.querySelector('.flow-card[data-card-id="${id}"]').closest('.flow-lane').dataset.status`);
  const until = async (id, status, ms = 6000) => { for (let t = 0; t < ms && await laneOf(id) !== status; t += 150) await sleep(150); return laneOf(id); };
  const orchestrator = async () => {
    await click('Workflow');
    await evaluate(`document.querySelector('.flow-workflow [data-orch]').click()`);
    await sleep(200);
    await click('Pekerjaan');
  };
  const openCard = async id => { await evaluate(`document.querySelector('.flow-card[data-card-id="${id}"]').click()`); await sleep(150); };
  await drag('ISS-001', 'review');
  assert.equal(await laneOf('ISS-001'), 'review', `Drag must persist the new status: ${await evaluate('document.body.innerText')}`);
  await drag('ISS-001', 'backlog');
  assert.equal(await laneOf('ISS-001'), 'backlog');
  await drag('ISS-002', 'selesai');
  assert.equal(await laneOf('ISS-002'), 'backlog', 'Unfinished dependencies must prevent completion');
  assert.ok(await evaluate(`document.querySelector('[role="alert"]').textContent.includes('dependensi')`));
  assert.equal(await evaluate(`Boolean(document.querySelector('.flow-page [data-orch]'))`), false, 'Queue controls live in Workflow');
  await click('Workflow');
  assert.equal(await evaluate(`document.querySelector('.flow-node[data-node="blueprint"]').dataset.state`), 'done');
  const node = id => `document.querySelector('.flow-node[data-node="${id}"]')`;
  assert.equal(await evaluate(`${node('issue:ISS-001')}.getAttribute('aria-current')`), 'step');
  await click('Lihat review kode');
  assert.equal(await evaluate(`document.querySelector('.flow-workflow-inspector').dataset.node`), 'review', 'The inspector follows the next node');
  await evaluate(`${node('issue:ISS-002')}.click()`);
  assert.equal(await evaluate(`${node('issue:ISS-002')}.getAttribute('aria-pressed')`), 'true');
  assert.ok(await evaluate(`document.querySelector('.flow-workflow-inspector').textContent.includes('ISS-001')`), 'Issue inspector shows its actual dependency');
  await click('Buka detail issue');
  assert.ok(await evaluate(`document.querySelector('.flow-drawer').textContent.includes('ISS-002')`), 'The inspector opens the matching issue');
  await click('Workflow');
  await evaluate(`document.querySelector('.flow-workflow [data-orch="start"]').click()`);
  await sleep(220);
  assert.equal(await evaluate(`${node('issue:ISS-001')}.dataset.state`), 'active', 'The live node follows the agent');
  await evaluate(`${node('issue:ISS-001')}.click()`);
  await evaluate(`(() => { const filter = document.querySelector('.flow-workflow select'); filter.value = 'ISS-001'; filter.dispatchEvent(new Event('change')); })()`);
  assert.ok(await evaluate(`[...document.querySelectorAll('.flow-workflow-log tbody tr')].every(row => row.cells[1].textContent === 'ISS-001')`), 'The activity filter only shows events for this issue');
  await click('Lihat log mentah');
  assert.ok(await evaluate(`document.querySelector('.flow-workflow-raw pre').textContent.includes('ISS-001 dijalankan')`), 'The original event can still be inspected');
  await click('Sembunyikan log mentah');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false });
  await screenshot('pipeline-workflow-hasil.png');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 820, deviceScaleFactor: 1, mobile: false });
  await click('Pekerjaan');
  assert.equal(await laneOf('ISS-001'), 'dikerjakan');
  assert.equal(await evaluate(`document.querySelector('.flow-card[data-status="dikerjakan"]').draggable`), false, 'Assigned running card must not be draggable');
  await openCard('ISS-001');
  assert.ok(await evaluate(`[...document.querySelectorAll('button')].find(e => e.textContent === 'Pindahkan tugas').disabled`), 'Status selector must also lock');
  await screenshot('kanban-revisi-hasil.png');
  await drag('ISS-001', 'backlog');
  assert.equal(await laneOf('ISS-001'), 'dikerjakan', 'A forged drag cannot move assigned work');
  await click('Workflow');
  await evaluate(`document.querySelector('.flow-workflow [data-orch="pause"]').click()`);
  let reviewNode;
  for (let attempt = 0; attempt < 45; attempt++) {
    reviewNode = await evaluate(`document.querySelector('.flow-node[data-node="review"]').dataset.state`);
    if (reviewNode === 'active') break;
    await sleep(120);
  }
  assert.equal(reviewNode, 'active', 'The agent report activates Review while Workflow stays open');
  assert.equal(await evaluate(`document.querySelector('.flow-workflow select').value`), 'ISS-001', 'The selected issue survives live updates');
  assert.ok(await evaluate(`document.querySelector('.flow-workflow-log').textContent.includes('Masuk review kode')`), 'The live report reaches the readable activity table');
  assert.equal(await evaluate(`${node('issue:ISS-001')}.getAttribute('aria-pressed')`), 'true', 'The inspected node survives live updates independently of the active step');
  await send('Emulation.setDeviceMetricsOverride', { width: 760, height: 620, deviceScaleFactor: 1, mobile: false });
  assert.ok(await evaluate(`(() => {
    const nodes = [...document.querySelectorAll('.flow-node')];
    return nodes[0].getBoundingClientRect().top < nodes[1].getBoundingClientRect().top && document.querySelector('.flow-node[data-node="review"]').getAttribute('aria-current') === 'step';
  })()`), 'The graph stacks in a narrow window and keeps the current issue node');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 820, deviceScaleFactor: 1, mobile: false });
  await click('Pekerjaan');
  assert.equal(await until('ISS-001', 'review'), 'review', 'A finished card waits in Review for the owner');
  assert.equal(await laneOf('ISS-002'), 'backlog', 'Pausing must stop queued work, and a card in Review holds what depends on it');
  // The owner sends it back with what to change; it comes back to Review; then the owner approves it.
  await openCard('ISS-001');
  await click('Minta revisi');
  await evaluate(`(() => { const note = document.querySelector('.flow-drawer textarea'); note.value = 'Tambahkan indeks pada kolom email.'; note.dispatchEvent(new Event('input')); })()`);
  await click('Kirim revisi');
  assert.equal(await laneOf('ISS-001'), 'dikerjakan', 'A revision sends the card back to its agent');
  assert.equal(await until('ISS-001', 'review'), 'review', 'The revised card returns to Review');
  await openCard('ISS-001');
  await screenshot('kanban-review-hasil.png');
  await click('Setujui');
  assert.equal(await laneOf('ISS-001'), 'selesai', 'Approving moves the card to Done');
  await click('Workflow');
  await evaluate(`(() => { const filter = document.querySelector('.flow-workflow select'); filter.value = ''; filter.dispatchEvent(new Event('change')); })()`);
  assert.equal(await evaluate(`document.querySelector('.flow-node[data-node="selesai"]').dataset.state`), 'waiting', 'One completed issue does not complete the aggregate workflow');
  await click('Pekerjaan');
  // Running again: each card waits for approval, and approving it starts the next.
  await orchestrator();
  for (const id of ['ISS-002', 'ISS-003']) {
    assert.equal(await until(id, 'review'), 'review', `${id} must reach Review`);
    await openCard(id);
    await click('Setujui');
  }
  assert.equal(await evaluate(`document.querySelectorAll('.flow-lane[data-status="selesai"] .flow-card').length`), 3, 'Queue must finish in dependency order');
  // Moved into progress by hand: an agent starts at once, no separate start.
  await drag('ISS-003', 'dikerjakan');
  assert.equal(await laneOf('ISS-003'), 'dikerjakan');
  assert.equal(await evaluate(`document.querySelector('.flow-card[data-card-id="ISS-003"]').draggable`), false, 'A card moved into progress must run (locked to its session)');
  assert.equal(await until('ISS-003', 'review'), 'review', 'The agent started by the move reports to Review');
  // Dark factory: an AI reviewer approves; the owner is not asked.
  await rail('Orkestrasi');
  await evaluate(`document.querySelector('.orch-mode[data-mode="dark"]').click()`);
  await sleep(800);
  await rail('Pipeline');
  await drag('ISS-003', 'dikerjakan');
  assert.equal(await until('ISS-003', 'review'), 'review');
  assert.ok(await evaluate(`Boolean(document.querySelector('.flow-card[data-card-id="ISS-003"] .flow-ai.busy'))`), 'In dark factory the card is under AI review');
  assert.equal(await until('ISS-003', 'selesai'), 'selesai', 'The AI reviewer approves it without the owner');
  // The same board in English: every word of the orchestration translated.
  await evaluate(`window.jarwoLang('en')`); await sleep(400);
  // Names, codes, sessions and what agents wrote (card titles, estimates, notes) stay as they are.
  const product = /^(Jarwo Terminal|Spec|Pipeline|Kanban|Blueprint|Issue Generator|OfficeHub|Daftar Tugas Harian|Diagram|MCP|Connector|Import Graph|Remote|Terminal|Chat|Tailscale|Workspace|CC|CX|OC|PS|P[0-9]|ISS-[0-9]+.*|Ctrl .|[0-9].*|sample-.*)$|my-app|Native|Rapikan|Review hook|jarwo-mobile|^D:/;
  const written = await evaluate(`[...document.querySelectorAll('.flow-card > b, .flow-card .sp-dim, .flow-label, .flow-code, .flow-drawer h3, .flow-report, .flow-drawer li')].map(e => e.textContent.trim())`);
  const untranslated = (await evaluate(`window.jarwoMissing(document.querySelector('.pipeline-root'))`)).filter(w => !product.test(w) && !written.includes(w));
  await screenshot('kanban-en-hasil.png');
  assert.deepEqual(untranslated, [], 'The Kanban in English leaves no Indonesian words');
  await click('Workflow');
  const workflowUntranslated = (await evaluate(`window.jarwoMissing(document.querySelector('.pipeline-root'))`)).filter(w => !product.test(w));
  assert.deepEqual(workflowUntranslated, [], 'Workflow controls and progress are translated');
  assert.ok(await evaluate(`document.querySelector('.flow-workflow-activity').textContent.includes('Latest workflow changes')`), 'Activity uses the English UI language');
  assert.ok(await evaluate(`document.querySelector('.flow-workflow-log').textContent.includes('All issues complete')`), 'Normalized events use the English UI language');
  assert.ok(await evaluate(`document.querySelector('.flow-workflow-log').textContent.includes('Marked done')`), 'A single issue completion is translated as an event, not a count');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false });
  await screenshot('pipeline-workflow-en-hasil.png');
  await evaluate(`window.jarwoLang('id')`); await sleep(200);
  console.log(JSON.stringify({ platformSelection: true, blueprintDelete: true, documentWrapping: true, revisionDelivered: true, revisionRequiresNotes: true, identifiableSessions: true, automaticStageAdvance: true, designOpensCanvas: true, orchestrationPage: true, dragDrop: true, dependencyGuard: true, sharedWorkViews: true, workflowProgress: true, activeCardLocked: true, pauseQueue: true, reviewGate: true, ownerRevision: true, allIssuesCompleted: true, manualMoveRuns: true, darkFactory: true }));
} finally {
  socket?.close();
  edge.kill();
}
