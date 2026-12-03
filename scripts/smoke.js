'use strict';

/**
 * Smoke test end-to-end: avvia Electron con il debugger remoto, interroga la UI
 * via Chrome DevTools Protocol e verifica che la dashboard legga i documenti.
 *
 *   npm run smoke
 *
 * Richiede un ambiente grafico (WSLg, X11 o Windows).
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const electronBinary = require('electron');
const projectRoot = path.join(__dirname, '..');
const fixtureRoot = path.join(projectRoot, 'sample-docs');
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdboard-smoke-'));
// copia su filesystem nativo: su drvfs (WSL) inotify non emette eventi
const sampleRoot = path.join(userDataDir, 'docs');
fs.cpSync(fixtureRoot, sampleRoot, { recursive: true });
const port = 9333;

fs.writeFileSync(
  path.join(userDataDir, 'settings.json'),
  JSON.stringify({ rootPath: sampleRoot, refreshMs: 30000, watchEnabled: true, sortBy: 'mtime' }, null, 2),
);

const child = spawn(electronBinary, ['.', '--no-sandbox', `--remote-debugging-port=${port}`], {
  cwd: projectRoot,
  env: { ...process.env, MDBOARD_USER_DATA: userDataDir },
  stdio: ['ignore', 'pipe', 'pipe'],
});

const logs = [];
child.stdout.on('data', (chunk) => logs.push(String(chunk)));
child.stderr.on('data', (chunk) => logs.push(String(chunk)));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForTarget(timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      /* il debugger non è ancora pronto */
    }
    await sleep(400);
  }
  throw new Error('debugger remoto non disponibile');
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    const listeners = new Set();
    let nextId = 1;

    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        const { resolve: done, reject: fail } = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) fail(new Error(message.error.message));
        else done(message.result);
        return;
      }
      for (const listener of listeners) listener(message);
    });

    socket.addEventListener('error', () => reject(new Error('websocket error')));

    socket.addEventListener('open', () => {
      resolve({
        send(method, params = {}) {
          const id = nextId++;
          socket.send(JSON.stringify({ id, method, params }));
          return new Promise((done, fail) => pending.set(id, { resolve: done, reject: fail }));
        },
        on(listener) {
          listeners.add(listener);
        },
        close() {
          socket.close();
        },
      });
    });
  });
}

async function cleanup() {
  try {
    child.kill('SIGTERM');
    await Promise.race([new Promise((resolve) => child.once('exit', resolve)), sleep(4000)]);
  } catch {
    /* ignore */
  }
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
      return;
    } catch {
      await sleep(400);
    }
  }
}

async function main() {
  const target = await waitForTarget();
  const client = await connect(target.webSocketDebuggerUrl);

  const problems = [];
  client.on((message) => {
    if (message.method === 'Runtime.exceptionThrown') {
      problems.push(message.params.exceptionDetails?.exception?.description || 'eccezione JS');
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      problems.push(message.params.args.map((arg) => arg.value ?? arg.description).join(' '));
    }
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      problems.push(message.params.entry.text);
    }
  });

  await client.send('Runtime.enable');
  await client.send('Log.enable');

  const evaluate = async (expression) => {
    const result = await client.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(`valutazione fallita: ${expression} — ${result.exceptionDetails.text}`);
    }
    return result.result.value;
  };

  const checks = [];
  const check = (name, condition, detail) => {
    checks.push({ name, ok: Boolean(condition), detail });
    if (!condition) problems.push(`${name}: ${detail}`);
  };

  // attende che il boot e la prima scansione finiscano
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const ready = await evaluate('document.querySelectorAll("#projectList .row").length');
    if (ready > 0) break;
    await sleep(400);
  }

  const projectNames = await evaluate('[...document.querySelectorAll("#projectList .row .row-title")].map(n => n.textContent.trim().split(" ")[0])');
  check('progetti elencati', projectNames.length === 4, JSON.stringify(projectNames));

  const scanInfo = await evaluate('document.getElementById("scanInfo").textContent');
  check('scanInfo contiene conteggi', /8 file/.test(scanInfo) && /3 progetti/.test(scanInfo), scanInfo);

  const fileRows = await evaluate('document.querySelectorAll("#fileList .row").length');
  check('file del progetto selezionato', fileRows === 3, `trovati ${fileRows}`);

  const docText = await evaluate('document.getElementById("docContent").innerText.slice(0, 200)');
  check('documento renderizzato', /Migrazione API v2/.test(docText) || docText.length > 50, docText.slice(0, 80));

  const badges = await evaluate('document.querySelectorAll("#fileList .flag-new").length');
  check('badge NEW presente al primo avvio', badges > 0, `${badges} badge`);

  const watchPill = await evaluate('document.getElementById("watchInfo").textContent');
  check('watcher attivo su fs nativo', watchPill === 'watch attivo', watchPill);

  // filtro di ricerca
  await evaluate(
    '(() => { const s = document.getElementById("search"); s.value = "standup"; s.dispatchEvent(new Event("input", { bubbles: true })); })()',
  );
  await sleep(250);
  const filtered = await evaluate('document.querySelectorAll("#projectList .row").length');
  check('filtro di ricerca', filtered === 1, `progetti visibili: ${filtered}`);
  await evaluate(
    '(() => { const s = document.getElementById("search"); s.value = ""; s.dispatchEvent(new Event("input", { bubbles: true })); })()',
  );
  await sleep(200);

  // apertura file dalla lista + vista sorgente
  await evaluate('document.querySelectorAll("#fileList .row")[2].click()');
  await sleep(500);
  const openedMeta = await evaluate('document.getElementById("docMeta").innerText');
  check('apertura file e metadati', openedMeta.includes('.md'), openedMeta.split('\n')[0]);

  await evaluate('document.querySelector("#modeToggle button[data-mode=source]").click()');
  await sleep(200);
  const hasSource = await evaluate('document.querySelectorAll("#docContent pre.source-view").length');
  check('toggle sorgente', hasSource === 1, `${hasSource}`);
  await evaluate('document.querySelector("#modeToggle button[data-mode=rendered]").click()');

  // outline
  await evaluate('document.getElementById("outlineBtn").click()');
  await sleep(200);
  const outlineItems = await evaluate('document.querySelectorAll("#outline .outline-list li").length');
  check('outline headings', outlineItems > 0, `${outlineItems} voci`);
  await evaluate('document.getElementById("outlineBtn").click()');

  // refresh manuale
  const before = await evaluate('document.getElementById("scanInfo").textContent');
  await evaluate('document.getElementById("refreshBtn").click()');
  await sleep(1200);
  const after = await evaluate('document.getElementById("scanInfo").textContent');
  check('refresh manuale', /8 file/.test(after), `${before} -> ${after}`);

  // conteggio auto-refresh
  const countdown = await evaluate('document.getElementById("countdown").textContent');
  check('countdown auto-refresh attivo', /^auto \d\d:\d\d$/.test(countdown), countdown);

  // cartella che sparisce mentre l'app è aperta -> banner, nessun crash
  const hiddenRoot = `${sampleRoot}-offline`;
  fs.renameSync(sampleRoot, hiddenRoot);
  await evaluate('document.getElementById("refreshBtn").click()');
  await sleep(900);
  const bannerVisible = await evaluate(
    '!document.getElementById("banner").classList.contains("hidden") && document.getElementById("banner").innerText',
  );
  check('root sparita gestita', Boolean(bannerVisible), String(bannerVisible).slice(0, 80));

  fs.renameSync(hiddenRoot, sampleRoot);
  await evaluate('document.getElementById("retryBtn").click()');
  await sleep(1200);
  const restored = await evaluate('document.querySelectorAll("#projectList .row").length');
  check('retry dopo il ritorno della cartella', restored === 4, `${restored} progetti`);

  // percorso non valido passato direttamente al main process
  const invalid = await evaluate(
    `window.mdboard.setFolder(${JSON.stringify(path.join(userDataDir, 'non-esiste'))}).then(r => r.ok)`,
  );
  check('main rifiuta un percorso inesistente', invalid === false, String(invalid));
  await evaluate(`window.mdboard.setFolder(${JSON.stringify(sampleRoot)})`);
  await sleep(900);

  // modifica su disco -> watcher -> badge UPD e documento aggiornato
  await evaluate(
    '[...document.querySelectorAll("#projectList .row")].find(r => r.dataset.project === "atlas-api").click()',
  );
  await sleep(400);
  await evaluate(
    '[...document.querySelectorAll("#fileList .row")].find(r => r.dataset.rel.endsWith("api-migration.md")).click()',
  );
  await sleep(700);
  const watched = path.join(sampleRoot, 'atlas-api', 'plans', '2026-02-api-migration.md');
  fs.appendFileSync(watched, '\n\n## Aggiornamento automatico\n\nRiga scritta dall\'agente alle 12:00.\n');
  await sleep(4000);
  const updatedBadges = await evaluate('document.querySelectorAll("#fileList .flag-updated").length');
  check('watch: badge UPD dopo modifica', updatedBadges > 0, `${updatedBadges} badge`);
  const liveText = await evaluate('document.getElementById("docContent").innerText');
  check('watch: documento ricaricato', /Aggiornamento automatico/.test(liveText), liveText.slice(-80));

  // segna tutto come visto -> i badge NEW/UPD spariscono
  await evaluate('document.getElementById("markAllBtn").click()');
  await sleep(700);
  const remainingFlags = await evaluate('document.querySelectorAll("#fileList .flag-new, #fileList .flag-updated").length');
  check('markAllSeen pulisce i badge', remainingFlags === 0, `${remainingFlags} rimasti`);

  await sleep(400);

  // auto-refresh temporizzato (30 s, il minimo selezionabile dalla UI)
  await evaluate(
    '(() => { const s = document.getElementById("refreshSelect"); s.value = "30000"; s.dispatchEvent(new Event("change", { bubbles: true })); })()',
  );
  let timerFired = false;
  const timerStart = Date.now();
  for (let second = 0; second < 45; second += 1) {
    await sleep(1000);
    const status = await evaluate('document.getElementById("statusLeft").textContent');
    if (/timer/.test(status)) {
      timerFired = true;
      break;
    }
  }
  check('auto-refresh temporizzato', timerFired, `dopo ${Math.round((Date.now() - timerStart) / 1000)} s`);

  if (process.env.MDBOARD_SHOT) {
    await client.send('Page.enable');
    const shot = await client.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(process.env.MDBOARD_SHOT, Buffer.from(shot.data, 'base64'));
    console.log(`screenshot: ${process.env.MDBOARD_SHOT}`);
  }

  const consoleErrors = logs
    .join('')
    .split('\n')
    .filter((line) => /CONSOLE.*(error|Error)|Refused to|Uncaught/i.test(line));
  check('nessun errore di console/CSP', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));

  client.close();

  const failures = checks.filter((item) => !item.ok);
  for (const item of checks) {
    console.log(`${item.ok ? '✔' : '✘'} ${item.name}${item.ok ? '' : ` — ${item.detail}`}`);
  }
  if (problems.length > 0) {
    console.log('\nProblemi rilevati:');
    for (const problem of problems.slice(0, 10)) console.log(`  • ${problem}`);
  }
  console.log(failures.length === 0 ? '\nSmoke test superato' : `\n${failures.length} controlli falliti`);

  await cleanup();
  process.exitCode = failures.length === 0 ? 0 : 1;
}

main().catch(async (error) => {
  console.error('✘ smoke test fallito:', error.message);
  console.error(logs.join('').split('\n').filter((line) => /error|Error|CONSOLE/.test(line)).slice(0, 20).join('\n'));
  await cleanup();
  process.exitCode = 1;
});
