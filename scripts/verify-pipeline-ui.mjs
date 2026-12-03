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
      const found = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => { const label = b.cloneNode(true); label.querySelectorAll('.flow-step-number').forEach(e => e.remove()); return label.textContent.trim() === ${JSON.stringify(text)} && b.getClientRects().length; }); if (!b || b.disabled) return false; b.click(); return true; })()`);
      if (found) { await sleep(180); return; }
      await sleep(120);
    }
    throw new Error(`Missing enabled button: ${text}\n${await evaluate('document.body.innerText')}`);
  };
  const rail = async title => { await evaluate(`document.querySelector('button[title="${title}"]').click()`); await sleep(250); };
  const screenshot = async name => { const r = await send('Page.captureScreenshot', { format: 'png' }); await writeFile(resolve('design/poc-mockups', name), Buffer.from(r.data, 'base64')); };
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 820, deviceScaleFactor: 1, mobile: false });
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
  await evaluate(`(() => { const platform = document.querySelector('.flow-page .sp-platform'); platform.value = 'web-desktop'; platform.dispatchEvent(new Event('change')); })()`);
  await click('Minta agen membuat desain');
  assert.equal(await evaluate(`document.querySelector('.win').dataset.view`), 'desain', 'Design request must open the canvas');
  await rail('Pipeline');
  await click('Pakai desain ini');
  await click('Setujui UI');
  assert.ok(await evaluate(`document.querySelector('[aria-current="step"]').textContent.includes('Issue Generator')`), 'UI approval must advance to issue generator');
  await click('Pengaturan Agen');
  await sleep(250);
  await screenshot('agents-revisi-hasil.png');
  await click('Issue Generator');
  await click('Buat issue'); await sleep(1400);
  await click('Buka Kanban');
  // Use the same DataTransfer across native drag events, then verify backend redraw.
  const drag = async (id, status) => {
    await evaluate(`(() => { const row = document.querySelector('.flow-card[data-card-id="${id}"]'); const lane = document.querySelector('.flow-lane[data-status="${status}"]'); const dataTransfer = new DataTransfer(); row.dispatchEvent(new DragEvent('dragstart', { bubbles:true, cancelable:true, dataTransfer })); lane.dispatchEvent(new DragEvent('dragover', { bubbles:true, cancelable:true, dataTransfer })); lane.dispatchEvent(new DragEvent('drop', { bubbles:true, cancelable:true, dataTransfer })); row.dispatchEvent(new DragEvent('dragend', { bubbles:true, dataTransfer })); })()`);
    await sleep(300);
  };
  const laneOf = id => evaluate(`document.querySelector('.flow-card[data-card-id="${id}"]').closest('.flow-lane').dataset.status`);
  await drag('ISS-001', 'review');
  assert.equal(await laneOf('ISS-001'), 'review', `Drag must persist the new status: ${await evaluate('document.body.innerText')}`);
  await drag('ISS-001', 'backlog');
  assert.equal(await laneOf('ISS-001'), 'backlog');
  await drag('ISS-002', 'selesai');
  assert.equal(await laneOf('ISS-002'), 'backlog', 'Unfinished dependencies must prevent completion');
  assert.ok(await evaluate(`document.querySelector('[role="alert"]').textContent.includes('dependensi')`));
  await click('Mulai Orchestrator');
  assert.equal(await laneOf('ISS-001'), 'dikerjakan');
  assert.equal(await evaluate(`document.querySelector('.flow-card[data-status="dikerjakan"]').draggable`), false, 'Assigned running card must not be draggable');
  await evaluate(`document.querySelector('.flow-card[data-status="dikerjakan"]').click()`);
  await sleep(100);
  assert.ok(await evaluate(`[...document.querySelectorAll('button')].find(e => e.textContent === 'Pindahkan tugas').disabled`), 'Status selector must also lock');
  await screenshot('kanban-revisi-hasil.png');
  await drag('ISS-001', 'backlog');
  assert.equal(await laneOf('ISS-001'), 'dikerjakan', 'A forged drag cannot move assigned work');
  await click('Jeda Orchestrator');
  await sleep(1900);
  assert.equal(await laneOf('ISS-001'), 'selesai', 'Pausing must allow active work to finish');
  assert.equal(await laneOf('ISS-002'), 'backlog', 'Pausing must stop queued work');
  await click('Mulai Orchestrator');
  await sleep(4200);
  assert.equal(await evaluate(`document.querySelectorAll('.flow-lane[data-status="selesai"] .flow-card').length`), 3, 'Queue must finish in dependency order');
  console.log(JSON.stringify({ platformSelection: true, blueprintDelete: true, documentWrapping: true, revisionDelivered: true, revisionRequiresNotes: true, identifiableSessions: true, automaticStageAdvance: true, designOpensCanvas: true, dragDrop: true, dependencyGuard: true, activeCardLocked: true, pauseQueue: true, allIssuesCompleted: true }));
} finally {
  socket?.close();
  edge.kill();
}
