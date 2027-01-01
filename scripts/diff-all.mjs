/**
 * diff-all.mjs
 *
 * Runs scripts/design-diff.mjs for every screen in design/screen-map.json × light/dark themes
 * and writes a consolidated Markdown scoreboard to .design-diff/SCOREBOARD.md.
 *
 * Usage:
 *   node scripts/diff-all.mjs [screenId ...]
 *
 * Examples:
 *   node scripts/diff-all.mjs          # Run all screens in design/screen-map.json
 *   node scripts/diff-all.mjs E01 E03  # Run only E01 and E03
 *
 * Inputs:
 *   - design/screen-map.json           Maps screen IDs -> routes, ?fixture=, masks, knownDiff, frames
 *   - .playwright-mcp/<id>-<theme>.png Live screenshots captured via Playwright MCP
 *
 * Output:
 *   - .design-diff/SCOREBOARD.md       Summary table with mismatch %, threshold, status, and worst band
 */

import { spawnSync } from 'node:child_process';
import console from 'node:console';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const SCREEN_MAP_PATH = path.resolve('design/screen-map.json');
const DIFF_SCRIPT_PATH = path.resolve('scripts/design-diff.mjs');
const OUTPUT_ROOT = path.resolve('.design-diff');
const SCOREBOARD_PATH = path.join(OUTPUT_ROOT, 'SCOREBOARD.md');
const DEFAULT_THEMES = ['light', 'dark'];

function loadScreenMap() {
  if (!fs.existsSync(SCREEN_MAP_PATH)) {
    throw new Error(`Missing screen map: ${SCREEN_MAP_PATH}`);
  }

  const raw = fs.readFileSync(SCREEN_MAP_PATH, 'utf8');
  const parsed = JSON.parse(raw);

  if (!Array.isArray(parsed.screens)) {
    throw new Error('design/screen-map.json must contain a "screens" array.');
  }

  return parsed;
}

function evaluateScreenTheme(screen, theme, config) {
  const refPath = path.resolve(
    screen.frames?.[theme] ??
      path.join(config.framesDir ?? 'design/frames', `${screen.id}-${theme}.png`),
  );
  const actualDir = config.actualDir ?? '.playwright-mcp';
  const actualPath = path.resolve(path.join(actualDir, `${screen.id}-${theme}.png`));
  const outDir = path.join(OUTPUT_ROOT, `${screen.id}-${theme}`);
  const threshold = screen.threshold ?? config.defaultThreshold ?? 2;

  if (!fs.existsSync(refPath)) {
    return {
      id: screen.id,
      theme,
      mismatch: '—',
      threshold: `${threshold}%`,
      status: 'MISSING_REF',
      worstBand: `Missing ${path.relative(process.cwd(), refPath)}`,
      knownDiff: screen.knownDiff ?? '',
    };
  }

  if (!fs.existsSync(actualPath)) {
    return {
      id: screen.id,
      theme,
      mismatch: '—',
      threshold: `${threshold}%`,
      status: 'MISSING_CAPTURE',
      worstBand: `Missing ${path.relative(process.cwd(), actualPath)}`,
      knownDiff: screen.knownDiff ?? '',
    };
  }

  const masksJson = JSON.stringify(screen.masks ?? []);
  const result = spawnSync(
    process.execPath,
    [
      DIFF_SCRIPT_PATH,
      '--ref',
      refPath,
      '--actual',
      actualPath,
      '--out',
      outDir,
      '--masks',
      masksJson,
    ],
    { encoding: 'utf8' },
  );

  if (result.status !== 0) {
    return {
      id: screen.id,
      theme,
      mismatch: 'ERR',
      threshold: `${threshold}%`,
      status: 'ERROR',
      worstBand: (result.stderr || result.stdout || 'diff failed').trim().replaceAll('\n', ' '),
      knownDiff: screen.knownDiff ?? '',
    };
  }

  const report = JSON.parse(fs.readFileSync(path.join(outDir, 'report.json'), 'utf8'));
  const topBand = report.worstBands?.[0];
  const worstBand = topBand
    ? `band ${topBand.band} (y ${topBand.yStart}-${topBand.yEnd}): ${topBand.mismatchPercent}%`
    : '—';

  const status =
    report.mismatchPercent <= threshold ? 'PASS' : screen.knownDiff ? 'KNOWN_DIFF' : 'FAIL';

  return {
    id: screen.id,
    theme,
    mismatch: `${report.mismatchPercent}%`,
    threshold: `${threshold}%`,
    status,
    worstBand,
    knownDiff: screen.knownDiff ?? '',
  };
}

function buildScoreboardMarkdown(rows) {
  const lines = [
    '# Design Diff Scoreboard',
    '',
    `Generated: ${new Date().toISOString()}`,
    '',
    '| Screen | Theme | Mismatch | Threshold | Status | Worst Band | Known Diff |',
    '| :--- | :--- | ---: | ---: | :--- | :--- | :--- |',
  ];

  for (const row of rows) {
    lines.push(
      `| ${row.id} | ${row.theme} | ${row.mismatch} | ${row.threshold} | ${row.status} | ${row.worstBand} | ${row.knownDiff || '—'} |`,
    );
  }

  lines.push('');
  return lines.join('\n');
}

function main() {
  const requestedIds = new Set(process.argv.slice(2));
  const config = loadScreenMap();

  const screens =
    requestedIds.size > 0
      ? config.screens.filter((screen) => requestedIds.has(screen.id))
      : config.screens;

  if (screens.length === 0) {
    throw new Error(
      `No matching screens found in design/screen-map.json for IDs: ${[...requestedIds].join(', ')}`,
    );
  }

  const rows = [];
  for (const screen of screens) {
    const themes =
      Array.isArray(screen.themes) && screen.themes.length > 0 ? screen.themes : DEFAULT_THEMES;
    for (const theme of themes) {
      rows.push(evaluateScreenTheme(screen, theme, config));
    }
  }

  fs.mkdirSync(OUTPUT_ROOT, { recursive: true });
  fs.writeFileSync(SCOREBOARD_PATH, buildScoreboardMarkdown(rows));

  console.log(`Scoreboard written to ${SCOREBOARD_PATH}`);
  for (const row of rows) {
    console.log(
      `  ${row.id} [${row.theme}] -> ${row.status} (${row.mismatch} / ${row.threshold}) | ${row.worstBand}`,
    );
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
