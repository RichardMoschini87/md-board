'use strict';

/* global marked, DOMPurify */

(() => {
  const api = window.mdboard;
  const $ = (id) => document.getElementById(id);

  const STATUS_LABELS = {
    done: 'fatto',
    progress: 'in corso',
    review: 'review',
    blocked: 'bloccato',
    todo: 'todo',
  };
  const STATUS_ORDER = { blocked: 0, progress: 1, review: 2, todo: 3, done: 4 };
  const CATEGORY_LABELS = {
    plan: 'plan',
    skill: 'skill',
    agent: 'agent',
    status: 'status',
    prompt: 'prompt',
    spec: 'spec',
    doc: 'doc',
  };
  const REFRESH_OPTIONS = [30000, 60000, 180000, 300000, 900000, 0];

  const state = {
    root: null,
    rootPath: null,
    settings: { refreshMs: 180000, sortBy: 'mtime', showSource: false, theme: 'dark' },
    lastSeen: {},
    projects: [],
    stats: null,
    scannedAt: 0,
    selectedProjectId: null,
    selectedFileRel: null,
    search: '',
    doc: { relPath: null, content: '', html: '', outline: [], mtimeMs: 0, error: null, mode: 'rendered' },
    outlineOpen: false,
    nextRefreshAt: 0,
    scanning: false,
    watch: { active: false, reason: null },
    toastTimer: null,
    lastScanAt: 0,
    pendingWatchScan: null,
  };

  const el = {
    rootBtn: $('rootBtn'),
    refreshBtn: $('refreshBtn'),
    markAllBtn: $('markAllBtn'),
    folderBtn: $('folderBtn'),
    emptyPickBtn: $('emptyPickBtn'),
    retryBtn: $('retryBtn'),
    refreshSelect: $('refreshSelect'),
    sortSelect: $('sortSelect'),
    search: $('search'),
    projectList: $('projectList'),
    projectCount: $('projectCount'),
    projectsEmpty: $('projectsEmpty'),
    fileList: $('fileList'),
    filesTitle: $('filesTitle'),
    filesEmpty: $('filesEmpty'),
    docTitle: $('docTitle'),
    docMeta: $('docMeta'),
    docContent: $('docContent'),
    outline: $('outline'),
    outlineBtn: $('outlineBtn'),
    revealBtn: $('revealBtn'),
    openBtn: $('openBtn'),
    modeToggle: $('modeToggle'),
    scanInfo: $('scanInfo'),
    watchInfo: $('watchInfo'),
    countdown: $('countdown'),
    banner: $('banner'),
    empty: $('empty'),
    toast: $('toast'),
    statusLeft: $('statusLeft'),
  };

  /* ---------------------------------------------------------------- */
  /* Utils                                                             */
  /* ---------------------------------------------------------------- */

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function relTime(ms) {
    if (!ms) return '—';
    const diff = Date.now() - ms;
    if (diff < 0) return 'adesso';
    if (diff < 45000) return 'adesso';
    const minutes = Math.round(diff / 60000);
    if (minutes < 60) return `${minutes} min fa`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h fa`;
    const days = Math.round(hours / 24);
    if (days === 1) return 'ieri';
    if (days < 30) return `${days} g fa`;
    return new Date(ms).toLocaleDateString('it-IT');
  }

  function clock(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const mm = Math.floor(total / 60);
    const ss = total % 60;
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  }

  function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function toast(message, kind = 'info') {
    el.toast.textContent = message;
    el.toast.className = `toast ${kind}`;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 3200);
  }

  function showBanner(html, kind = 'warn') {
    el.banner.innerHTML = `<div class="banner-inner"><span class="banner-text">${html}</span><button class="banner-close" type="button" title="Chiudi">✕</button></div>`;
    el.banner.className = `banner ${kind}`;
  }

  function hideBanner() {
    el.banner.className = 'banner hidden';
    el.banner.innerHTML = '';
  }

  function badgeFor(file) {
    const seen = Number(state.lastSeen[file.relPath] || 0);
    if (!seen) return 'new';
    if (file.mtimeMs > seen + 1500) return 'updated';
    return null;
  }

  function allFiles() {
    return state.projects.flatMap((project) => project.files.map((file) => ({ ...file, projectId: project.id, projectName: project.name })));
  }

  function fileByRel(relPath) {
    for (const project of state.projects) {
      const found = project.files.find((file) => file.relPath === relPath);
      if (found) return { file: found, project };
    }
    return null;
  }

  function normalizeRel(input) {
    const stack = [];
    for (const part of input.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') stack.pop();
      else stack.push(part);
    }
    return stack.join('/');
  }

  /* ---------------------------------------------------------------- */
  /* Filtri / ordinamento                                              */
  /* ---------------------------------------------------------------- */

  function matchesQuery(file, query) {
    if (!query) return true;
    const haystack = [
      file.name,
      file.title,
      file.subPath,
      file.relPath,
      file.agent,
      file.status,
      file.category,
      file.summary,
      ...(file.tags || []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return query
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .every((token) => haystack.includes(token));
  }

  function visibleProjects() {
    const query = state.search.trim();
    if (!query) return state.projects;
    const result = [];
    for (const project of state.projects) {
      const projectMatches = `${project.name} ${project.relPath}`.toLowerCase().includes(query.toLowerCase());
      const files = projectMatches ? project.files : project.files.filter((file) => matchesQuery(file, query));
      if (files.length > 0 || projectMatches) result.push({ ...project, files });
    }
    return result;
  }

  function sortFiles(files) {
    const mode = state.settings.sortBy;
    const list = [...files];
    if (mode === 'name') {
      list.sort((a, b) => a.title.localeCompare(b.title, 'it', { numeric: true }));
    } else if (mode === 'status') {
      list.sort((a, b) => {
        const sa = STATUS_ORDER[a.status] ?? 9;
        const sb = STATUS_ORDER[b.status] ?? 9;
        if (sa !== sb) return sa - sb;
        return b.mtimeMs - a.mtimeMs;
      });
    } else {
      list.sort((a, b) => b.mtimeMs - a.mtimeMs);
    }
    return list;
  }

  /* ---------------------------------------------------------------- */
  /* Rendering liste                                                   */
  /* ---------------------------------------------------------------- */

  function renderProjects() {
    const projects = visibleProjects();
    el.projectCount.textContent = String(projects.length);

    if (!state.root) {
      el.projectList.innerHTML = '';
      el.projectsEmpty.classList.add('hidden');
      return;
    }

    if (projects.length === 0) {
      el.projectList.innerHTML = '';
      el.projectsEmpty.classList.remove('hidden');
      el.projectsEmpty.textContent = state.projects.length === 0 ? 'Nessun progetto in questa cartella' : 'Nessun progetto corrisponde al filtro';
      return;
    }
    el.projectsEmpty.classList.add('hidden');

    el.projectList.innerHTML = projects
      .map((project) => {
        const newCount = project.files.filter((file) => badgeFor(file)).length;
        const latest = project.files.reduce((max, file) => Math.max(max, file.mtimeMs), 0);
        const active = project.id === state.selectedProjectId ? ' active' : '';
        return `
          <li class="row project-row${active}" data-project="${esc(project.id)}" tabindex="0">
            <div class="row-main">
              <span class="row-title">
                ${esc(project.name)}
                <span class="count">${project.files.length}</span>
              </span>
              <span class="row-sub">${latest ? relTime(latest) : 'vuoto'}</span>
            </div>
            <span class="row-side">
              ${newCount > 0 ? `<span class="dot-new" title="${newCount} file nuovi o aggiornati"></span>` : ''}
            </span>
          </li>`;
      })
      .join('');
  }

  function renderFiles() {
    const entry = visibleProjects().find((project) => project.id === state.selectedProjectId);
    if (!entry) {
      el.fileList.innerHTML = '';
      el.filesTitle.textContent = 'File';
      el.filesEmpty.classList.add('hidden');
      return;
    }

    el.filesTitle.innerHTML = `${esc(entry.name)} <span class="count">${entry.files.length}</span>`;
    const files = sortFiles(entry.files);

    if (files.length === 0) {
      el.fileList.innerHTML = '';
      el.filesEmpty.classList.remove('hidden');
      return;
    }
    el.filesEmpty.classList.add('hidden');

    el.fileList.innerHTML = files
      .map((file) => {
        const flag = badgeFor(file);
        const active = file.relPath === state.selectedFileRel ? ' active' : '';
        const sub = [file.subPath !== file.name ? file.subPath : null, relTime(file.mtimeMs)].filter(Boolean).join(' · ');
        return `
          <li class="row file-row${active}" data-rel="${esc(file.relPath)}" data-project="${esc(file.projectId)}" tabindex="0">
            <div class="row-main">
              <span class="row-title">${esc(file.title)}</span>
              <span class="row-sub">${esc(sub)}</span>
              <span class="row-tags">
                <span class="badge cat-${esc(file.category)}">${esc(CATEGORY_LABELS[file.category] || file.category)}</span>
                ${file.status ? `<span class="badge st-${esc(file.status)}">${esc(STATUS_LABELS[file.status] || file.status)}</span>` : ''}
                ${file.agent ? `<span class="badge agent" title="Agent">@${esc(file.agent)}</span>` : ''}
                ${flag ? `<span class="badge flag-${flag}">${flag === 'new' ? 'NEW' : 'UPD'}</span>` : ''}
              </span>
            </div>
            <span class="row-side size">${esc(formatSize(file.size))}</span>
          </li>`;
      })
      .join('');
  }

  /* ---------------------------------------------------------------- */
  /* Documento                                                         */
  /* ---------------------------------------------------------------- */

  function splitFrontmatter(text) {
    const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/.exec(text);
    if (!match) return { data: {}, body: text };
    const data = {};
    for (const line of match[1].split(/\r?\n/)) {
      const kv = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
      if (!kv) continue;
      const key = kv[1].toLowerCase();
      const value = kv[2].trim().replace(/^["']|["']$/g, '');
      data[key] = value.startsWith('[') && value.endsWith(']')
        ? value.slice(1, -1).split(',').map((item) => item.trim()).filter(Boolean)
        : value;
    }
    return { data, body: text.slice(match[0].length) };
  }

  function frontmatterHtml(data) {
    const entries = Object.entries(data).filter(([, value]) => value !== '' && !(Array.isArray(value) && value.length === 0));
    if (entries.length === 0) return '';
    const rows = entries
      .map(([key, value]) => {
        const rendered = Array.isArray(value)
          ? value.map((item) => `<span class="badge tag">${esc(item)}</span>`).join(' ')
          : esc(value);
        return `<dt>${esc(key)}</dt><dd>${rendered}</dd>`;
      })
      .join('');
    return `<details class="frontmatter"><summary>Metadati <span class="count">${entries.length}</span></summary><dl>${rows}</dl></details>`;
  }

  function renderMarkdown(markdownText) {
    marked.setOptions({ gfm: true, breaks: false, headerIds: false, mangle: false });
    const { data, body } = splitFrontmatter(markdownText);
    const raw = marked.parse(body);
    const clean = DOMPurify.sanitize(raw, {
      FORBID_TAGS: ['style', 'iframe', 'form', 'object', 'embed', 'script'],
      FORBID_ATTR: ['style', 'onerror', 'onclick'],
      ADD_ATTR: ['target', 'rel', 'id'],
    });

    const holder = document.createElement('div');
    holder.innerHTML = clean;

    holder.querySelectorAll('input[type="checkbox"]').forEach((input) => {
      input.setAttribute('disabled', 'disabled');
    });

    const outline = [];
    holder.querySelectorAll('h1, h2, h3, h4').forEach((heading, index) => {
      const id = `sec-${index}`;
      heading.id = id;
      outline.push({
        id,
        level: Number(heading.tagName.slice(1)),
        text: heading.textContent.trim(),
      });
    });

    holder.querySelectorAll('table').forEach((table) => {
      if (table.parentElement?.classList.contains('table-wrap')) return;
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      table.replaceWith(wrap);
      wrap.appendChild(table);
    });

    holder.querySelectorAll('a[href]').forEach((anchor) => {
      const href = anchor.getAttribute('href') || '';
      anchor.removeAttribute('target');
      if (/^https?:/i.test(href)) anchor.setAttribute('rel', 'noreferrer noopener');
    });

    return { html: frontmatterHtml(data) + holder.innerHTML, outline };
  }

  function renderOutline() {
    const outline = state.doc.outline || [];
    if (!state.outlineOpen || outline.length === 0) {
      el.outline.classList.add('hidden');
      el.outlineBtn.classList.remove('active');
      return;
    }
    el.outlineBtn.classList.add('active');
    el.outline.classList.remove('hidden');
    el.outline.innerHTML = `
      <div class="outline-head">Indice <span class="count">${outline.length}</span></div>
      <ul class="outline-list">
        ${outline
          .map(
            (item) =>
              `<li class="lvl-${Math.min(item.level, 4)}"><button type="button" data-target="${item.id}">${esc(item.text || '(senza titolo)')}</button></li>`,
          )
          .join('')}
      </ul>`;
  }

  function renderDoc({ keepScroll = false } = {}) {
    const doc = state.doc;
    const scroller = el.docContent;
    const previousScroll = keepScroll ? scroller.scrollTop : 0;

    el.docTitle.textContent = doc.title || 'Nessun documento';

    if (!doc.relPath) {
      el.docMeta.textContent = 'Seleziona un file dalla lista';
      el.docContent.innerHTML = `
        <div class="doc-placeholder">
          <span class="empty-mark">✎</span>
          <p>Seleziona un markdown dal progetto per leggerlo qui.</p>
        </div>`;
      el.outline.classList.add('hidden');
      return;
    }

    el.docMeta.innerHTML = [
      `<code>${esc(doc.relPath)}</code>`,
      doc.mtimeMs ? `<span>modificato ${esc(relTime(doc.mtimeMs))}</span>` : null,
      doc.size ? `<span>${esc(formatSize(doc.size))}</span>` : null,
      doc.status ? `<span class="badge st-${esc(doc.status)}">${esc(STATUS_LABELS[doc.status] || doc.status)}</span>` : null,
      doc.agent ? `<span class="badge agent">@${esc(doc.agent)}</span>` : null,
      ...(doc.tags || []).map((tag) => `<span class="badge tag">#${esc(tag)}</span>`),
    ]
      .filter(Boolean)
      .join('');

    if (doc.error) {
      el.docContent.innerHTML = `<div class="doc-error"><strong>Impossibile leggere il file</strong><p>${esc(doc.error)}</p></div>`;
      el.outline.classList.add('hidden');
      return;
    }

    if (state.doc.mode === 'source') {
      el.docContent.innerHTML = `<pre class="source-view"><code>${esc(doc.content)}</code></pre>`;
      el.outline.classList.add('hidden');
      el.outlineBtn.classList.remove('active');
      scroller.scrollTop = previousScroll;
      return;
    }

    el.docContent.innerHTML = doc.html;
    renderOutline();
    scroller.scrollTop = keepScroll ? previousScroll : 0;
  }

  async function openFile(relPath, { silent = false } = {}) {
    const match = fileByRel(relPath);
    if (!match) return;
    if (state.selectedProjectId !== match.project.id) {
      state.selectedProjectId = match.project.id;
      renderProjects();
    }
    state.selectedFileRel = relPath;
    renderFiles();

    const previous = state.doc.relPath;
    const result = await api.readFile(relPath);
    if (!result.ok) {
      state.doc = {
        ...state.doc,
        relPath,
        title: match.file.title,
        content: '',
        html: '',
        outline: [],
        status: match.file.status,
        agent: match.file.agent,
        tags: match.file.tags,
        size: match.file.size,
        mtimeMs: match.file.mtimeMs,
        error: result.error?.message || 'Errore sconosciuto',
      };
      renderDoc({ keepScroll: previous === relPath });
      return;
    }

    const { html, outline } = renderMarkdown(result.data.content);
    state.doc = {
      relPath,
      title: match.file.title,
      content: result.data.content,
      html,
      outline,
      status: match.file.status,
      agent: match.file.agent,
      tags: match.file.tags,
      size: result.data.size,
      mtimeMs: result.data.mtimeMs,
      error: null,
      mode: state.doc.mode,
    };
    renderDoc({ keepScroll: previous === relPath });

    state.lastSeen[relPath] = result.data.mtimeMs;
    if (!silent) {
      api.markSeen(relPath, result.data.mtimeMs);
      renderProjects();
      renderFiles();
      el.statusLeft.textContent = `Aperto ${relPath}`;
    }
  }

  function currentDocSelection() {
    return state.doc.relPath;
  }

  /* ---------------------------------------------------------------- */
  /* Scan                                                              */
  /* ---------------------------------------------------------------- */

  function scheduleNextRefresh() {
    const interval = state.settings.refreshMs;
    state.nextRefreshAt = interval > 0 ? Date.now() + interval : 0;
  }

  function applyScan(data, reason) {
    const openDoc = state.doc.relPath;
    const previousMtime = state.doc.mtimeMs;

    state.root = data.root;
    state.rootPath = data.root;
    state.projects = data.projects;
    state.stats = data.stats;
    state.scannedAt = data.scannedAt;
    state.lastScanAt = Date.now();

    const visible = visibleProjects();
    if (!visible.some((project) => project.id === state.selectedProjectId)) {
      const preferred = state.projects.find((project) => project.files.length > 0) || state.projects[0] || null;
      state.selectedProjectId = preferred ? preferred.id : null;
      if (!openDoc) state.selectedFileRel = null;
    }

    if (openDoc) {
      const found = fileByRel(openDoc);
      if (!found) {
        state.doc = { ...state.doc, relPath: null, content: '', html: '', outline: [], error: null, mtimeMs: 0 };
        state.selectedFileRel = null;
      } else {
        state.selectedProjectId = found.project.id;
        state.selectedFileRel = openDoc;
        if (found.file.mtimeMs !== previousMtime) {
          openFile(openDoc, { silent: true }).then(() => {
            if (reason !== 'open') toast('Documento aggiornato sul disco', 'info');
          });
        }
      }
    }

    el.rootBtn.textContent = data.root;
    el.rootBtn.title = `${data.root} — clic per cambiare cartella`;
    el.empty.classList.add('hidden');
    el.retryBtn.classList.add('hidden');

    const truncated = data.stats.truncated ? ` · limite ${data.stats.maxFiles} file raggiunto` : '';
    el.scanInfo.textContent = `${data.stats.files} file · ${data.stats.projects} progetti${truncated}`;
    el.scanInfo.className = `pill${data.stats.truncated ? ' warn' : ''}`;
    el.statusLeft.textContent = `Scansione ${reason} completata in ${data.durationMs} ms`;

    if (data.stats.errors?.length) {
      showBanner(
        `<strong>Alcune cartelle non sono leggibili:</strong> ${esc(data.stats.errors.slice(0, 3).join(' · '))}`,
        'warn',
      );
    } else if (reason !== 'open') {
      hideBanner();
    }

    renderProjects();
    renderFiles();
    scheduleNextRefresh();
  }

  async function scan({ reason = 'manuale' } = {}) {
    if (state.scanning || !state.rootPath) return;
    state.scanning = true;
    el.refreshBtn.classList.add('spin');
    try {
      const result = await api.scan();
      if (result.ok) {
        applyScan(result.data, reason);
      } else {
        handleScanError(result.error, reason);
      }
    } catch (error) {
      handleScanError({ code: 'EIPC', message: error.message }, reason);
    } finally {
      state.scanning = false;
      el.refreshBtn.classList.remove('spin');
    }
  }

  function handleScanError(error, reason) {
    state.nextRefreshAt = 0;
    if (error.code === 'ENOENT' || error.code === 'ENOROOT' || error.code === 'ENOTDIR') {
      state.root = null;
      state.projects = [];
      state.stats = null;
      el.rootBtn.textContent = error.root || state.rootPath || 'Cartella non trovata';
      el.empty.classList.remove('hidden');
      el.retryBtn.classList.toggle('hidden', !state.rootPath);
      el.projectList.innerHTML = '';
      el.fileList.innerHTML = '';
      el.projectCount.textContent = '0';
      el.scanInfo.textContent = 'cartella non trovata';
      el.scanInfo.className = 'pill warn';
      showBanner(
        `<strong>Cartella non raggiungibile.</strong> ${esc(error.message)}${error.root ? ` — <code>${esc(error.root)}</code>` : ''} Riprova o seleziona un'altra cartella.`,
        'error',
      );
    } else {
      showBanner(`<strong>Errore di scansione:</strong> ${esc(error.message)}`, 'error');
      el.scanInfo.textContent = 'errore di scansione';
      el.scanInfo.className = 'pill warn';
    }
    el.statusLeft.textContent = `Scansione (${reason}) fallita: ${error.message}`;
  }

  /* ---------------------------------------------------------------- */
  /* Cartella                                                          */
  /* ---------------------------------------------------------------- */

  async function chooseFolder() {
    const picked = await api.pickFolder();
    if (!picked.ok || !picked.path) return;
    el.statusLeft.textContent = `Apertura ${picked.path}…`;
    const result = await api.setFolder(picked.path);
    if (result.ok) {
      state.doc = { ...state.doc, relPath: null, content: '', html: '', outline: [], error: null };
      state.selectedProjectId = null;
      state.selectedFileRel = null;
      applyScan(result.data, 'iniziale');
      const first = state.projects.find((project) => project.files.length > 0);
      if (first) {
        state.selectedProjectId = first.id;
        renderProjects();
        renderFiles();
      }
      toast('Cartella caricata', 'success');
    } else {
      handleScanError(result.error, 'selezione cartella');
    }
  }

  async function markAllSeen() {
    const entries = allFiles().map((file) => ({ relPath: file.relPath, mtimeMs: file.mtimeMs }));
    if (entries.length === 0) return;
    await api.markAllSeen(entries);
    for (const entry of entries) state.lastSeen[entry.relPath] = entry.mtimeMs;
    renderProjects();
    renderFiles();
    toast('Tutti i file segnati come visti', 'success');
  }

  /* ---------------------------------------------------------------- */
  /* Eventi UI                                                         */
  /* ---------------------------------------------------------------- */

  function handleFsChanged() {
    const wait = 4000 - (Date.now() - state.lastScanAt);
    if (wait > 0) {
      if (!state.pendingWatchScan) {
        state.pendingWatchScan = setTimeout(() => {
          state.pendingWatchScan = null;
          handleFsChanged();
        }, wait);
      }
      return;
    }
    el.statusLeft.textContent = 'Modifica rilevata sul disco…';
    scan({ reason: 'watch' });
  }

  function bindEvents() {
    el.folderBtn.addEventListener('click', chooseFolder);
    el.emptyPickBtn.addEventListener('click', chooseFolder);
    el.retryBtn.addEventListener('click', () => scan({ reason: 'riprova' }));
    el.rootBtn.addEventListener('click', chooseFolder);
    el.refreshBtn.addEventListener('click', () => scan({ reason: 'manuale' }));
    el.markAllBtn.addEventListener('click', markAllSeen);

    el.refreshSelect.addEventListener('change', async () => {
      const value = Number(el.refreshSelect.value);
      state.settings.refreshMs = value;
      scheduleNextRefresh();
      await api.updateSettings({ refreshMs: value });
      toast(value === 0 ? 'Auto-refresh disattivato' : `Auto-refresh ogni ${clock(value)}`, 'info');
    });

    el.sortSelect.addEventListener('change', async () => {
      state.settings.sortBy = el.sortSelect.value;
      await api.updateSettings({ sortBy: el.sortSelect.value });
      renderFiles();
    });

    el.search.addEventListener('input', () => {
      state.search = el.search.value;
      const visible = visibleProjects();
      if (!visible.some((project) => project.id === state.selectedProjectId)) {
        state.selectedProjectId = visible[0]?.id ?? null;
      }
      renderProjects();
      renderFiles();
    });

    el.search.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        el.search.value = '';
        state.search = '';
        renderProjects();
        renderFiles();
        el.search.blur();
      }
    });

    el.projectList.addEventListener('click', (event) => {
      const row = event.target.closest('[data-project]');
      if (!row) return;
      state.selectedProjectId = row.dataset.project;
      const visible = visibleProjects().find((project) => project.id === state.selectedProjectId);
      const files = visible ? sortFiles(visible.files) : [];
      if (!files.some((file) => file.relPath === state.selectedFileRel)) {
        state.selectedFileRel = files[0]?.relPath ?? null;
        if (state.selectedFileRel) openFile(state.selectedFileRel);
        else {
          state.doc = { ...state.doc, relPath: null, content: '', html: '', outline: [], error: null };
          renderDoc();
        }
      }
      renderProjects();
      renderFiles();
    });

    el.fileList.addEventListener('click', (event) => {
      const row = event.target.closest('[data-rel]');
      if (!row) return;
      openFile(row.dataset.rel);
    });

    const onRowKey = (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const row = event.target.closest('[data-rel], [data-project]');
      if (!row) return;
      event.preventDefault();
      row.click();
    };
    el.projectList.addEventListener('keydown', onRowKey);
    el.fileList.addEventListener('keydown', onRowKey);

    el.modeToggle.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-mode]');
      if (!button) return;
      state.doc.mode = button.dataset.mode;
      el.modeToggle.querySelectorAll('button').forEach((btn) => {
        btn.classList.toggle('active', btn === button);
      });
      renderDoc({ keepScroll: true });
    });

    el.outlineBtn.addEventListener('click', () => {
      state.outlineOpen = !state.outlineOpen;
      renderOutline();
    });

    el.outline.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-target]');
      if (!button) return;
      document.getElementById(button.dataset.target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      button.closest('li')?.classList.add('seen');
    });

    el.docContent.addEventListener('click', (event) => {
      const anchor = event.target.closest('a');
      if (!anchor) return;
      const href = anchor.getAttribute('href') || '';
      event.preventDefault();
      if (/^(https?:|mailto:)/i.test(href)) {
        api.openUrl(href);
        return;
      }
      if (href.startsWith('#')) {
        document.getElementById(href.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (/\.mdx?$/i.test(href.split('#')[0].split('?')[0])) {
        const currentDir = state.doc.relPath.split('/').slice(0, -1).join('/');
        const target = normalizeRel(`${currentDir}/${decodeURI(href.split('#')[0].split('?')[0])}`);
        if (fileByRel(target)) {
          openFile(target);
          return;
        }
        toast(`File non trovato: ${target}`, 'warn');
      }
    });

    el.revealBtn.addEventListener('click', () => {
      if (state.doc.relPath) api.revealInFolder(state.doc.relPath);
    });

    el.openBtn.addEventListener('click', async () => {
      if (!state.doc.relPath) return;
      const result = await api.openInEditor(state.doc.relPath);
      if (result.ok === false) toast(result.error?.message || 'Impossibile aprire il file', 'error');
    });

    el.banner.addEventListener('click', (event) => {
      if (event.target.closest('.banner-close')) hideBanner();
    });

    document.addEventListener('keydown', (event) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === 'r') {
        event.preventDefault();
        scan({ reason: 'manuale' });
        return;
      }
      if (event.key === 'F5') {
        event.preventDefault();
        scan({ reason: 'manuale' });
        return;
      }
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName ?? '');
      if (!typing && event.key === '/') {
        event.preventDefault();
        el.search.focus();
      }
    });

    api.onDocsChanged(handleFsChanged);

    api.onWatchStatus((payload) => {
      state.watch = payload;
      renderWatchInfo();
    });
  }

  function renderWatchInfo() {
    if (!state.settings.watchEnabled) {
      el.watchInfo.textContent = 'watch off';
      el.watchInfo.className = 'pill ghost';
      el.watchInfo.title = 'File watcher disattivato dalle impostazioni';
      return;
    }
    if (state.watch.active) {
      el.watchInfo.textContent = 'watch attivo';
      el.watchInfo.className = 'pill ok';
      el.watchInfo.title = 'Le modifiche ai markdown vengono rilevate automaticamente';
    } else if (state.watch.reason && state.watch.reason !== 'disabled') {
      el.watchInfo.textContent = 'solo polling';
      el.watchInfo.className = 'pill ghost';
      el.watchInfo.title = `Notifiche filesystem non disponibili (${state.watch.reason}): aggiornamento solo a intervallo`;
    } else {
      el.watchInfo.textContent = 'watch off';
      el.watchInfo.className = 'pill ghost';
      el.watchInfo.title = 'File watcher disattivato';
    }
  }

  function startTicker() {
    setInterval(() => {
      if (state.nextRefreshAt > 0) {
        const left = state.nextRefreshAt - Date.now();
        el.countdown.textContent = `auto ${clock(left)}`;
        el.countdown.className = left < 15000 ? 'pill warn' : 'pill ghost';
        if (left <= 0) {
          state.nextRefreshAt = 0;
          if (!state.scanning) scan({ reason: 'timer' });
        }
      } else {
        el.countdown.textContent = state.settings.refreshMs > 0 ? 'auto —' : 'auto off';
        el.countdown.className = 'pill ghost';
      }
      // aggiorna i tempi relativi senza rifare tutto il DOM
      document.querySelectorAll('[data-rel-time]').forEach((node) => {
        node.textContent = relTime(Number(node.dataset.relTime));
      });
    }, 1000);
  }

  /* ---------------------------------------------------------------- */
  /* Boot                                                              */
  /* ---------------------------------------------------------------- */

  async function boot() {
    const stateData = await api.getState();
    state.settings = { ...state.settings, ...stateData.settings };
    state.lastSeen = stateData.lastSeen || {};
    state.watch = stateData.watch || { active: false, reason: null };
    document.documentElement.dataset.theme = state.settings.theme === 'light' ? 'light' : 'dark';

    el.refreshSelect.value = String(
      REFRESH_OPTIONS.includes(state.settings.refreshMs) ? state.settings.refreshMs : 180000,
    );
    if (el.refreshSelect.value === '180000' && state.settings.refreshMs !== 180000) {
      el.refreshSelect.value = '180000';
    }
    el.sortSelect.value = state.settings.sortBy;
    el.modeToggle.querySelectorAll('button').forEach((button) => {
      button.classList.toggle('active', button.dataset.mode === state.doc.mode);
    });
    renderWatchInfo();

    bindEvents();
    startTicker();

    if (!stateData.root) {
      el.empty.classList.remove('hidden');
      el.scanInfo.textContent = 'nessuna cartella';
      el.projectList.innerHTML = '';
      el.fileList.innerHTML = '';
      renderDoc();
      return;
    }

    state.root = stateData.root;
    state.rootPath = stateData.root;
    el.rootBtn.textContent = stateData.root;
    el.empty.classList.add('hidden');
    renderDoc();
    await scan({ reason: 'avvio' });

    if (state.projects.length > 0) {
      const first = state.projects.find((project) => project.files.length > 0);
      if (first) {
        state.selectedProjectId = first.id;
        renderProjects();
        renderFiles();
        const files = sortFiles(first.files);
        const newest = files[0];
        if (newest) openFile(newest.relPath, { silent: true });
      }
    }
  }

  boot().catch((error) => {
    showBanner(`<strong>Errore di avvio:</strong> ${esc(error.message)}`, 'error');
    el.statusLeft.textContent = `Avvio fallito: ${error.message}`;
  });
})();
