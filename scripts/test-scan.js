'use strict';

/**
 * Test headless dello scanner (nessuna GUI).
 *
 *   npm run test:scan
 */

const assert = require('node:assert/strict');
const path = require('node:path');

const { scan, parseYamlSubset, splitFrontmatter, firstHeading, normalizeStatus } = require('../lib/scanner');

const sampleRoot = path.join(__dirname, '..', 'sample-docs');

async function main() {
  // --- unit: frontmatter + heading
  const doc = '---\ntitle: "Hello world"\nstatus: wip\ntags: [a, b]\nagent: builder\n---\n\n# Fallback heading\n';
  const { data, body } = splitFrontmatter(doc);
  assert.equal(data.title, 'Hello world');
  assert.deepEqual(data.tags, ['a', 'b']);
  assert.equal(normalizeStatus(data.status), 'progress');
  assert.equal(firstHeading(body), 'Fallback heading');

  const yaml = parseYamlSubset('status: blocked\nsteps:\n  - uno\n  - due\ncount: 3');
  assert.equal(yaml.status, 'blocked');
  assert.deepEqual(yaml.steps, ['uno', 'due']);
  assert.equal(yaml.count, 3);

  // --- integrazione: scan della fixture
  const result = await scan(sampleRoot);
  const names = result.projects.map((project) => project.name);
  assert.deepEqual(names, ['atlas-api', 'aurora-web', 'orchestrator', '(root)']);

  const atlas = result.projects.find((project) => project.name === 'atlas-api');
  assert.equal(atlas.files.length, 3);

  const plan = atlas.files.find((file) => file.name === '2026-02-api-migration.md');
  assert.equal(plan.title, 'Migrazione API v2');
  assert.equal(plan.status, 'progress');
  assert.equal(plan.category, 'plan');
  assert.equal(plan.agent, 'builder');
  assert.deepEqual(plan.tags.sort(), ['api', 'refactor']);
  assert.ok(plan.subPath.includes('/'), `subPath inatteso: ${plan.subPath}`);

  const skill = atlas.files.find((file) => file.name === 'migration-checklist.md');
  assert.equal(skill.category, 'skill');
  assert.equal(skill.status, 'todo');

  const standup = result.projects.find((project) => project.name === 'aurora-web').files.find((file) => file.category === 'status');
  assert.ok(standup, 'la categoria status deve essere inferita dal nome cartella');
  assert.equal(standup.title.startsWith('Standup'), true);

  const rootProject = result.projects.find((project) => project.id === '__root__');
  assert.equal(rootProject.files.length, 1);
  assert.equal(rootProject.files[0].category, 'doc');

  assert.equal(result.stats.files, 8);
  assert.equal(result.stats.projects, 3);
  assert.equal(result.stats.truncated, false);

  // --- errore su cartella inesistente
  await assert.rejects(() => scan(path.join(sampleRoot, 'non-esiste')), (error) => error.code === 'ENOENT');

  console.log('✔ scanner: 3 progetti, 8 file, frontmatter/categorie/stati ok');
  console.log(`  durata scan: ${result.durationMs} ms`);
  console.table(
    result.projects.flatMap((project) =>
      project.files.map((file) => ({
        progetto: project.name,
        file: file.subPath,
        titolo: file.title.slice(0, 40),
        stato: file.status || '-',
        categoria: file.category,
      })),
    ),
  );
}

main().catch((error) => {
  console.error('✘ test fallito:', error.message);
  process.exitCode = 1;
});
