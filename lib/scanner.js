'use strict';

/**
 * Scanner di documentazione markdown.
 *
 * Struttura attesa:
 *   <root>/
 *     progetto-a/
 *       plan.md
 *       agents/reviewer.md
 *     progetto-b/
 *       ...
 *     note.md            <- i file md nella root finiscono nel progetto virtuale "(root)"
 *
 * Lo scan restituisce solo metadati leggeri: il contenuto viene letto su richiesta.
 */

const fs = require('node:fs/promises');
const path = require('node:path');

const MD_EXTENSIONS = new Set(['.md', '.markdown', '.mdx']);
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  'dist',
  'build',
  'out',
  'coverage',
  '.next',
  '.nuxt',
  '.cache',
  '__pycache__',
  '.venv',
  'venv',
  '.idea',
  'vendor',
  '.turbo',
]);

const HEAD_BYTES = 16384;
const MAX_FILES = 6000;
const MAX_DEPTH = 5;
const HEAD_CONCURRENCY = 24;
const ROOT_PROJECT_ID = '__root__';

/** cache: absPath -> { mtimeMs, size, meta } */
const headCache = new Map();

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function isMarkdown(name) {
  return MD_EXTENSIONS.has(path.extname(name).toLowerCase());
}

function decodeBuffer(buf) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('latin1').decode(buf);
  }
}

function unquote(value) {
  const v = value.trim();
  if (
    (v.startsWith('"') && v.endsWith('"') && v.length > 1) ||
    (v.startsWith("'") && v.endsWith("'") && v.length > 1)
  ) {
    return v.slice(1, -1);
  }
  return v;
}

function parseInlineValue(raw) {
  const value = unquote(raw);
  if (value.startsWith('[') && value.endsWith(']')) {
    return value
      .slice(1, -1)
      .split(',')
      .map((s) => unquote(s))
      .filter(Boolean);
  }
  if (/^(true|yes)$/i.test(value)) return true;
  if (/^(false|no)$/i.test(value)) return false;
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return value;
}

/**
 * Parser YAML volutamente minimale: chiavi scalari, liste inline `[a, b]`
 * e liste a blocchi con `- voce`.
 */
function parseYamlSubset(source) {
  const out = {};
  let listKey = null;
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line.trim() || line.trim().startsWith('#')) continue;

    const listItem = /^\s*-\s+(.*)$/.exec(line);
    if (listItem && listKey) {
      out[listKey].push(unquote(listItem[1]));
      continue;
    }

    const kv = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;

    const key = kv[1].toLowerCase();
    const value = kv[2].trim();
    if (value === '') {
      out[key] = [];
      listKey = key;
    } else {
      out[key] = parseInlineValue(value);
      listKey = null;
    }
  }
  return out;
}

function splitFrontmatter(text) {
  if (!/^---\r?\n/.test(text)) return { data: {}, body: text };
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/.exec(text);
  if (!match) return { data: {}, body: text };
  return { data: parseYamlSubset(match[1]), body: text.slice(match[0].length) };
}

function firstHeading(body) {
  let inFence = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const atx = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (atx) return stripInlineMarkdown(atx[1]);
    const setext = /^\s{0,3}(=+|-{2,})\s*$/.test(line);
    if (setext) continue;
  }
  return null;
}

function stripInlineMarkdown(text) {
  return text
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .trim();
}

const STATUS_MAP = [
  ['done', /^(done|completed|complete|finished|closed|shipped|✅|🟢)$/i],
  ['progress', /^(in[-_ ]?progress|progress|wip|active|doing|running|🔵|🟡)$/i],
  ['blocked', /^(blocked|waiting|on[-_ ]?hold|paused|⛔|🔴)$/i],
  ['review', /^(review|in[-_ ]?review|qa|testing|👀)$/i],
  ['todo', /^(todo|pending|planned|backlog|next|⚪)$/i],
];

function normalizeStatus(value) {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  for (const [status, re] of STATUS_MAP) {
    if (re.test(raw)) return status;
  }
  return null;
}

const CATEGORY_RULES = [
  ['plan', /plan|piano|roadmap|todo/i],
  ['skill', /skill|abilit/i],
  ['agent', /agent|agente/i],
  ['status', /status|stato|standup|daily|diary|log/i],
  ['prompt', /prompt/i],
  ['spec', /spec|rfc|design|arch/i],
];

function inferCategory(frontmatter, projectName, dirName, fileName) {
  const declared = frontmatter.category ?? frontmatter.type ?? frontmatter.kind;
  if (typeof declared === 'string') {
    for (const [category, re] of CATEGORY_RULES) {
      if (re.test(declared)) return category;
    }
  }
  const haystack = `${dirName} ${fileName} ${projectName}`;
  for (const [category, re] of CATEGORY_RULES) {
    if (re.test(haystack)) return category;
  }
  return 'doc';
}

async function readHead(absPath) {
  const handle = await fs.open(absPath, 'r');
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    return decodeBuffer(buffer.subarray(0, bytesRead));
  } finally {
    await handle.close().catch(() => {});
  }
}

function buildMetaFromText(text, stat, info) {
  const { data, body } = splitFrontmatter(text);
  const rawTitle = [data.title, data.name, data.heading].find((v) => typeof v === 'string' && v.trim());
  const title = (rawTitle && stripInlineMarkdown(rawTitle)) || firstHeading(body) || info.name;
  const status = normalizeStatus(
    [data.status, data.state, data.state_status, data.progress].find((v) => typeof v === 'string'),
  );
  const tags = Array.isArray(data.tags)
    ? data.tags.map(String)
    : typeof data.tags === 'string'
      ? data.tags.split(',').map((t) => t.trim()).filter(Boolean)
      : [];
  const agent =
    typeof data.agent === 'string'
      ? data.agent
      : typeof data.owner === 'string'
        ? data.owner
        : typeof data.author === 'string'
          ? data.author
          : null;

  const updated =
    typeof data.updated === 'string' ? data.updated : typeof data.date === 'string' ? data.date : null;

  return {
    title,
    status: status || null,
    agent: agent ? stripInlineMarkdown(agent) : null,
    updated,
    tags,
    category: inferCategory(data, info.projectName, info.dirName, info.name),
    summary: typeof data.summary === 'string' ? stripInlineMarkdown(data.summary) : null,
    hasFrontmatter: Object.keys(data).length > 0,
    mtimeMs: stat.mtimeMs,
    size: stat.size,
  };
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

async function collectEntries(rootAbs) {
  const projectDirs = [];
  const rootFiles = [];
  const rootEntries = await fs.readdir(rootAbs, { withFileTypes: true });

  for (const entry of rootEntries) {
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
      projectDirs.push(entry.name);
    } else if (entry.isFile() && isMarkdown(entry.name)) {
      rootFiles.push(entry.name);
    }
  }

  projectDirs.sort((a, b) => a.localeCompare(b, 'it', { numeric: true }));

  const state = { count: 0, truncated: false };
  const collected = [];
  const errors = [];

  async function walk(dirAbs, project, depth) {
    if (state.count >= MAX_FILES) {
      state.truncated = true;
      return;
    }
    let entries;
    try {
      entries = await fs.readdir(dirAbs, { withFileTypes: true });
    } catch (error) {
      errors.push(`${toPosix(path.relative(rootAbs, dirAbs))}: ${error.code || error.message}`);
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'it', { numeric: true }));

    for (const entry of entries) {
      if (state.count >= MAX_FILES) {
        state.truncated = true;
        return;
      }
      const abs = path.join(dirAbs, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (depth >= MAX_DEPTH) continue;
        if (SKIP_DIRS.has(entry.name)) continue;
        if (entry.name.startsWith('.') && entry.name !== '.agents' && entry.name !== '.claude') continue;
        await walk(abs, project, depth + 1);
      } else if (entry.isFile() && isMarkdown(entry.name)) {
        state.count += 1;
        collected.push({
          abs,
          projectId: project.id,
          projectName: project.name,
          projectRel: project.relPath,
          relPath: toPosix(path.relative(rootAbs, abs)),
          subPath: toPosix(path.relative(path.join(rootAbs, project.relPath === '.' ? '' : project.relPath), abs)),
          name: entry.name,
          dirName: path.basename(path.dirname(abs)),
        });
      }
    }
  }

  for (const name of projectDirs) {
    await walk(path.join(rootAbs, name), { id: name, name, relPath: name }, 1);
  }

  if (rootFiles.length > 0) {
    const rootProject = { id: ROOT_PROJECT_ID, name: '(root)', relPath: '.' };
    for (const name of rootFiles) {
      if (state.count >= MAX_FILES) {
        state.truncated = true;
        break;
      }
      const abs = path.join(rootAbs, name);
      state.count += 1;
      collected.push({
        abs,
        projectId: rootProject.id,
        projectName: rootProject.name,
        projectRel: '.',
        relPath: toPosix(name),
        subPath: toPosix(name),
        name,
        dirName: '.',
      });
    }
  }

  return { collected, errors, truncated: state.truncated };
}

async function enrich(entry) {
  let stat;
  try {
    stat = await fs.stat(entry.abs);
  } catch (error) {
    return null;
  }

  const cached = headCache.get(entry.abs);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return { ...entry, ...cached.meta };
  }

  let text = '';
  try {
    text = await readHead(entry.abs);
  } catch {
    text = '';
  }

  const meta = buildMetaFromText(text, stat, entry);
  headCache.set(entry.abs, { mtimeMs: stat.mtimeMs, size: stat.size, meta });

  return { ...entry, ...meta };
}

function pruneCache(seenPaths) {
  if (headCache.size < 5000) return;
  for (const key of headCache.keys()) {
    if (!seenPaths.has(key)) headCache.delete(key);
  }
}

/**
 * @param {string} rootAbs
 * @param {{ maxDepth?: number, maxFiles?: number }} [options]
 */
async function scan(rootAbs, options = {}) {
  const started = Date.now();
  const resolvedRoot = path.resolve(rootAbs);

  const rootStat = await fs.stat(resolvedRoot);
  if (!rootStat.isDirectory()) {
    const error = new Error('Il percorso selezionato non è una cartella');
    error.code = 'ENOTDIR';
    throw error;
  }

  const { collected, errors, truncated } = await collectEntries(resolvedRoot);

  const enriched = await mapLimit(collected, HEAD_CONCURRENCY, async (entry) => {
    try {
      return await enrich(entry);
    } catch (error) {
      errors.push(`${entry.relPath}: ${error.code || error.message}`);
      return null;
    }
  });

  const files = enriched.filter(Boolean).map((file) => {
    const { abs, projectRel, dirName, ...rest } = file;
    return rest;
  });

  pruneCache(new Set(collected.map((entry) => entry.abs)));

  const byProject = new Map();
  for (const file of files) {
    if (!byProject.has(file.projectId)) {
      byProject.set(file.projectId, {
        id: file.projectId,
        name: file.projectName,
        relPath: file.projectRel,
        files: [],
      });
    }
    byProject.get(file.projectId).files.push(file);
  }

  const projects = [...byProject.values()].sort((a, b) => {
    if (a.id === ROOT_PROJECT_ID) return 1;
    if (b.id === ROOT_PROJECT_ID) return -1;
    return a.name.localeCompare(b.name, 'it', { numeric: true });
  });

  for (const project of projects) {
    project.files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    project.counts = project.files.reduce(
      (acc, file) => {
        acc.total += 1;
        if (file.status) acc[file.status] = (acc[file.status] || 0) + 1;
        return acc;
      },
      { total: 0 },
    );
  }

  return {
    root: resolvedRoot,
    rootName: path.basename(resolvedRoot) || resolvedRoot,
    scannedAt: Date.now(),
    durationMs: Date.now() - started,
    projects,
    stats: {
      files: files.length,
      projects: projects.filter((p) => p.id !== ROOT_PROJECT_ID).length,
      truncated,
      maxFiles: options.maxFiles ?? MAX_FILES,
      errors: errors.slice(0, 20),
    },
  };
}

function resetCache() {
  headCache.clear();
}

module.exports = {
  scan,
  resetCache,
  // esportati per i test
  parseYamlSubset,
  splitFrontmatter,
  firstHeading,
  normalizeStatus,
  inferCategory,
};
