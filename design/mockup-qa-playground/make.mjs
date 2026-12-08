// Mockups for the QA playground, v2: on the left the QA sessions and the chosen
// one's chat (watch an agent in automation, interrupt it for a test of your own);
// the VM's size chosen on the playground's own card; the owner records examples
// (drive the VM, pick an element, say what should happen, positive or negative);
// an agent explores from those examples.
// Usage: node make.mjs, then node render.mjs (1440x820 PNGs + a text-overflow check).
import { readFileSync, writeFileSync } from "node:fs";

const old = readFileSync(new URL("../mockup-qa/10-playground.html", import.meta.url), "utf8");
const RAIL = old.slice(old.indexOf('<nav class="rail">'), old.indexOf("</nav>") + 6);

const ICON = (d, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24">${d.split("|").map((p) => `<path d="${p}"/>`).join("")}</svg>`;
const I = {
  qa: "M9 3h6|M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3|M7.5 14h9",
  docker: "M3 12h18c0 5-4 8-9 8s-8-3-9-8z|M5 12V9h3v3|M8 12V9h3v3|M11 12V9h3v3|M8 9V6h3v3|M11 9V6h3v3|M14 12V9h3v3",
  check: "M5 12l5 5 9-10",
  x: "M6 6l12 12|M18 6L6 18",
  down: "M6 9l6 6 6-6",
  up: "M12 19V5|M5 12l7-7 7 7",
  play: "M7 4l13 8-13 8z",
  pause: "M7 4h4v16H7z|M13 4h4v16h-4z",
  plus: "M12 5v14|M5 12h14",
  dots: "M5 12h.01|M12 12h.01|M19 12h.01",
  target: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z|M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z|M12 1v4|M12 19v4|M1 12h4|M19 12h4",
  note: "M4 4h16v12H8l-4 4z|M8 9h8|M8 12h5",
  cursor: "M5 3l14 8-6 2-2 6z",
  power: "M12 3v8|M6.3 6.3a8 8 0 1 0 11.4 0",
  rec: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  hand: "M7 11V5a2 2 0 0 1 4 0v5|M11 10V4a2 2 0 0 1 4 0v6|M15 10V6a2 2 0 0 1 4 0v8a7 7 0 0 1-7 7h-1a7 7 0 0 1-6-3.5L3 13a2 2 0 0 1 3.4-2L8 13",
  branch: "M6 3v12|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 9a9 9 0 0 1-9 9",
};

// A QA session: the agent as its logo, the workspace and branch; what it is doing.
const session = (agent, branch, mode, state, on = false) => `<div class="qs${on ? " on" : ""}"><span class="a-agent ${agent}">${agent.toUpperCase()}</span><div><b>my-app <span>· ${branch}</span></b><small>${mode}</small></div><span class="st ${state[0]}">${state[1]}</span></div>`;

// The left column: the QA sessions, then the chosen one's chat and its input.
const chat = ({ sessions, msgs, input, interrupt = false }) => `<aside class="qchat">
  <div class="qc-top"><b>QA sessions</b><span class="fill"></span><span class="qc-new">${ICON(I.plus)}</span></div>
  <div class="qc-list">${sessions}</div>
  <div class="qc-body">${msgs}</div>
  <div class="qc-in${interrupt ? " int" : ""}">${input}</div>
</aside>`;

const me = (t) => `<div class="m-me">${t}</div>`;
const ai = (t) => `<div class="m-ai">${t}</div>`;
const sys = (t) => `<div class="m-sys">${t}</div>`;
const step = (n, t, r, tone) => `<div class="m-step"><span class="n">${n}</span><span>${t}</span><span class="r ${tone}">${r}</span></div>`;

const tabs = `<div class="tabs now-tabs"><div class="tab"><span class="a-agent cc">CC</span><span>Leave calendar</span></div><div class="tab"><span class="a-agent cx">CX</span><span>Leave notifications</span></div><div class="tab v"><span>Pipeline</span></div><div class="tab v"><span>Orchestration</span></div><div class="tab v on"><span>QA</span><span class="tx">${ICON(I.x)}</span></div><span class="plus">${ICON(I.plus)}</span><span class="fill"></span><span class="more">${ICON(I.dots)}</span><span class="caps"><span>—</span><span>☐</span><span>✕</span></span></div>`;

const status = (vm) => `<footer class="t-status"><span class="a-agent cc">CC</span><span>43% 5h</span><span class="a-agent cx">CX</span><span>34% 5h</span><span>3 sessions running</span><span class="dk">${ICON(I.docker)}${vm}</span><span class="fill"></span></footer>`;

const driver = (who) => `<span class="pg-mode"><i class="${who === "agent" ? "on" : ""}">Agent</i><i class="${who === "me" ? "on" : ""}">I drive</i></span>`;
const head = (acts) => `<div class="pg-h"><div><b>Playground</b><small>One VM to try things, by you or an agent</small></div><span class="fill"></span>${acts}</div>`;

const page = (file, ribbon, left, vm, body) => writeFileSync(new URL(file, import.meta.url), `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="atomic.css"><link rel="stylesheet" href="look.css"><link rel="stylesheet" href="qa.css"><link rel="stylesheet" href="flow.css"><link rel="stylesheet" href="pipeline.css"><link rel="stylesheet" href="playground.css"></head>
<body>
<div class="win qa-win">
  ${RAIL}
  ${left}
  <main class="t-page"><div class="col" style="flex:1">${tabs}<div class="pg">${body}</div></div></main>
  ${status(vm)}
</div>
<div class="ribbon">QA<b>${ribbon}</b></div>
</body></html>
`);

const seg = (values, on) => `<div class="segs">${values.map((v) => `<i class="${v === on ? "on" : ""}">${v}</i>`).join("")}</div>`;

// The VM card, its size chosen here (off: all of it; running: one line, Change opens it).
const vmCard = (running) => running
  ? `<div class="card">
      <div class="card-h">${ICON(I.docker)}<b>Playground VM</b><span class="a-pill ok">running</span></div>
      <div class="sizes"><span><b>4 GB</b> RAM</span>·<span><b>2</b> CPU</span>·<span><b>10 GB</b> disk</span><span class="link">Change</span></div>
    </div>`
  : `<div class="card">
      <div class="card-h">${ICON(I.docker)}<b>Playground VM</b><span class="a-pill off">off</span></div>
      <div class="vmopt"><span>RAM</span>${seg(["2 GB", "4 GB", "8 GB", "16 GB"], "8 GB")}</div>
      <div class="vmopt"><span>CPU</span>${seg(["1", "2", "4"], "4")}</div>
      <div class="vmopt"><span>Disk</span>${seg(["10 GB", "20 GB", "40 GB"], "10 GB")}</div>
      <div class="vmopt"><span>Screen</span>${seg(["1280×800", "1440×900", "390×844"], "1280×800")}</div>
      <div class="vmurl"><span>App</span><span class="box">http://host.docker.internal:3000</span></div>
      <p class="hint">Used when the VM starts, and on Reset VM. This PC has <b>32 GB RAM, 12 CPUs</b>. Docker Desktop has no disk limit: the VM runs without one.</p>
    </div>`;

const leaveForm = (picked) => `<div class="pg-form"><h4>Request leave</h4><label>Type<span class="inp sel">Annual leave</span></label><div class="two"><label>Start<span class="inp">12 Dec 2026</span></label><label>End<span class="inp focus${picked ? " picked" : ""}">10 Dec 2026</span></label></div><span class="pay">Send request</span></div>`;

const chk = (on) => `<span class="chk${on ? " on" : ""}">${on ? ICON(I.check) : ""}</span>`;

// 1 · The VM is off: its size is set on its card; the chat waits for a session.
page("01-vm-off-size.html", "QA chat on the left; size the VM on its own card", chat({
  sessions: session("cc", "main", "Playground", ["off", "VM off"], true) + session("cx", "iss-004-leave-dates", "Automation · Pipeline", ["ok", "passed 5/5"]),
  title: "main", mode: "Playground · VM off",
  msgs: `<div class="qc-empty">${ICON(I.qa)}<b>Nothing tried yet</b><span>Start the VM, then tell the agent what to try, or drive it yourself and record examples for it.</span></div>`,
  input: `<span class="ph">Start the VM to ask the agent</span><span class="send off">${ICON(I.up)}</span>`,
}), "Docker Desktop · running", `
  ${head(`${driver("agent")}<span class="gbtn p">${ICON(I.power)}Start VM</span>`)}
  <div class="pg-b">
    <div class="pg-screen">
      <div class="off-screen"><div class="msg">${ICON(I.power)}<b>The VM is off</b>Start it to try things: drive it yourself, or ask the agent in the chat. It starts with the size on the right.</div></div>
    </div>
    <div class="pg-side">
      ${vmCard(false)}
      <div class="card">
        <div class="card-h">${ICON(I.note)}<b>Examples</b><small>none yet</small></div>
        <ol class="how">
          <li><i>1</i><span>Choose <b>I drive</b> and press <b>Record example</b>.</span></li>
          <li><i>2</i><span>Pick an element, say what should happen: <b>positive</b> (it works) or <b>negative</b> (it must be refused).</span></li>
          <li><i>3</i><span>The agent explores from your examples: other values, other paths.</span></li>
        </ol>
      </div>
    </div>
  </div>`);

// 2 · Recording an example: the owner drives, picks the End field and marks it negative.
page("02-record-example.html", "Record an example: pick an element, mark it positive or negative", chat({
  sessions: session("cc", "main", "Playground · you drive", ["busy", "recording"], true) + session("cx", "iss-004-leave-dates", "Automation · Pipeline", ["ok", "passed 5/5"]),
  title: "main", mode: "Playground · you drive",
  msgs: me("Try sick leave without a doctor's letter") +
    ai("Chose Sick leave, 2 days, no attachment, and sent it.") +
    step(1, "Sent without a letter", "refused ✓", "ok") +
    ai("Refused with <i>“A doctor’s letter is needed for sick leave”</i>. Saved as a negative example.") +
    sys(`${ICON(I.hand)}You took the VM · recording example 3`),
  input: `<span class="ph">Ask the agent… it waits while you drive</span><span class="send">${ICON(I.up)}</span>`,
}), "1 QA VM running", `
  ${head(`<span class="a-pill live">● LIVE</span><span class="a-pill recx">● Recording 00:38</span>${driver("me")}<span class="gbtn d">Reset VM</span><span class="gbtn d">Stop</span>`)}
  <div class="pg-b">
    <div class="pg-screen">
      <div class="vm pg-vm">
        <div class="vm-chrome"><span class="dots"><i></i><i></i><i></i></span><span class="url">localhost:3000/leave/new</span><span class="vm-tools"><i class="on" title="Pick an element">${ICON(I.target)}</i></span></div>
        <div class="vm-rec"><span class="rdot"></span><span>Recording · your clicks and typing are steps. Pick an element to say what should happen.</span><span class="fill"></span><span class="x">Cancel</span></div>
        <div class="vm-page"><div class="shop-h"><b>OfficeHub</b><span>Rina · Employee</span></div>
          ${leaveForm(true)}
          <div class="pop" style="left: 150px; top: 186px">
            <div class="pop-h"><code>input</code>End "10 Dec 2026"</div>
            <div class="pop-t">Must be refused: the end is before the start. Expect "End date must be after the start date".</div>
            <div class="pop-seg"><span class="pos">${ICON(I.check)}Positive</span><span class="on neg">${ICON(I.x)}Negative</span></div>
            <div class="pop-a"><span>Cancel</span><span class="add">${ICON(I.plus)}Add mark<kbd>Ctrl ↵</kbd></span></div>
          </div>
        </div>
      </div>
      <div class="rec-bar"><span class="name"><span class="kind neg">−</span><b>End before start</b><small>4 steps · 1 mark</small></span><span class="gbtn ghost">Discard</span><span class="gbtn p">${ICON(I.check)}Save example</span></div>
    </div>
    <div class="pg-side">
      <div class="card">
        <div class="card-h">${ICON(I.rec)}<b>Steps recorded</b><small>example 3</small></div>
        <ol class="steps">
          <li><div><span>Open</span> <code>/leave/new</code></div></li>
          <li><div><span>Choose Type →</span> Annual leave</div></li>
          <li><div><span>Type Start</span> <code>12 Dec 2026</code></div></li>
          <li class="mark"><div><span>Type End</span> <code>10 Dec 2026</code><span class="note">Negative · must be refused, with the end-date message</span></div></li>
        </ol>
      </div>
      <div class="card">
        <div class="card-h">${ICON(I.note)}<b>Examples</b><small>2 saved</small></div>
        <div class="ex"><span class="kind pos">+</span><div><b>Annual leave, 3 days</b><small>5 steps · request is sent</small></div><span></span></div>
        <div class="ex"><span class="kind neg">−</span><div><b>Sick leave without a letter</b><small>2 steps · refused</small></div><span></span></div>
      </div>
      ${vmCard(true)}
    </div>
  </div>`);

// 3 · Automation: the agent explores from the examples, its steps in the chat; the owner interrupts.
page("03-explore-examples.html", "Watch automation in the chat, interrupt it for a test of your own", chat({
  sessions: session("cc", "main", "Automation · from 2 examples", ["violet", "5 / 9"], true) + session("cx", "iss-004-leave-dates", "Automation · Pipeline", ["ok", "passed 5/5"]),
  title: "main", mode: "Automation · from 2 examples",
  msgs: me("Explore from <b>Annual leave, 3 days</b> and <b>End before start</b>, 5 tries each") +
    step(1, "Start and end the same day", "refused ✓", "ok") +
    step(2, "End 30 days earlier, across a month", "accepted ✕", "bad") +
    `<div class="m-find"><b>Found: a leave that ends before it starts was sent</b><span>31 Jan → 1 Jan 2027, no message · 02:41 in the recording</span></div>` +
    step(3, "4 days over a weekend", "sent ✓", "ok") +
    step(4, "12 days, over the yearly quota", "trying…", "run"),
  input: `<span class="draft">After this one, try a half-day leave on 1 Jan, a public holiday</span><span class="int-b">${ICON(I.pause)}Interrupt</span><span class="send">${ICON(I.up)}</span>`,
  interrupt: true,
}), "1 QA VM running", `
  ${head(`<span class="a-pill live">● LIVE</span><span class="a-pill rec">REC 03:12</span>${driver("agent")}<span class="gbtn d">Stop</span>`)}
  <div class="pg-b">
    <div class="pg-screen">
      <div class="vm pg-vm">
        <div class="vm-chrome"><span class="dots"><i></i><i></i><i></i></span><span class="url">localhost:3000/leave/new</span></div>
        <div class="vm-page"><div class="shop-h"><b>OfficeHub</b><span>Rina · Employee</span></div>
          <div class="pg-form"><h4>Request leave</h4><label>Type<span class="inp sel">Annual leave</span></label><div class="two"><label>Start<span class="inp">2 Jan 2027</span></label><label>End<span class="inp">13 Jan 2027</span></label></div><span class="pay">Send request</span></div>
          <span class="agent-cursor" style="left: 330px; top: 204px">${ICON(I.cursor)}<em>Claude</em></span>
        </div>
      </div>
    </div>
    <div class="pg-side">
      <div class="card">
        <div class="card-h">${ICON(I.note)}<b>Examples</b><small>3 · 2 chosen</small></div>
        <div class="ex">${chk(true)}<div><b>Annual leave, 3 days</b><small>positive · 5 steps</small></div><span class="kind pos">+</span></div>
        <div class="ex">${chk(false)}<div><b>Sick leave without a letter</b><small>negative · 2 steps</small></div><span class="kind neg">−</span></div>
        <div class="ex">${chk(true)}<div><b>End before start</b><small>negative · 4 steps</small></div><span class="kind neg">−</span></div>
        <div class="ex-set">
          <div class="vmopt"><span>Tries per example</span>${seg(["3", "5", "10"], "5")}</div>
          <span class="gbtn d wide">${ICON(I.spark)}Explore again</span>
        </div>
      </div>
      <div class="card">
        <div class="card-h">${ICON(I.spark)}<b>Found</b><small>1 so far</small></div>
        <div class="find"><b>Accepted a leave that ends before it starts</b><span>31 Jan → 1 Jan 2027 was sent with no message.</span><small>From your negative example "End before start"</small></div>
      </div>
      ${vmCard(true)}
    </div>
  </div>`);

console.log("written 01-03");
