import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../engine.js');
const B = require('../brilliant.js');
const AI = require('../ai.js');
const Classics = require('../classics.js');

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('Zero residual go-9x9-master slug across active runtime & tooling files', () => {
  const files = [
    'index.html', 'site.js', 'versions.js', 'sw.js', 'manifest.webmanifest',
    'sitemap.xml', 'app.js', 'ai.js', 'brilliant.js',
    'tools/history.mjs', 'tools/directory-names.mjs', 'tools/verify.mjs'
  ];
  for (const f of files) {
    const text = read(f);
    assert.doesNotMatch(text, /go-9x9-master/i, `Residual go-9x9-master found in ${f}`);
  }
});

test('GoBrilliant snapback & double-atari tactical analysis and classification', () => {
  const snapSetup = B.BRILLIANT_SETUPS.find(s => s.id === 'setup-snapback-9');
  assert.ok(snapSetup);
  const st = B.buildSetupState(E, snapSetup);
  const a9 = E.parseCoord('A9');
  const tac = B.analyzeGoTactics(E, st, a9);
  assert.equal(tac.isThrowIn || tac.isAtari || tac.isCapture, true);

  const daSetup = B.BRILLIANT_SETUPS.find(s => s.id === 'setup-double-atari-9');
  assert.ok(daSetup);
  const st2 = B.buildSetupState(E, daSetup);
  const e5 = E.parseCoord('E5');
  const tac2 = B.analyzeGoTactics(E, st2, e5);
  assert.equal(tac2.isDoubleAtari, true, 'E5 should be detected as double atari');

  const cls = B.classifyCandidate(E, st2, {
    idx: e5, r: Math.floor(e5 / 9), c: e5 % 9, pass: false,
    visits: 10, prior: 0.09, winRate: 0.82, scoreDiff: 8.5, pv: [e5]
  }, [
    { idx: e5, winRate: 0.82, scoreDiff: 8.5, prior: 0.09 },
    { idx: E.parseCoord('A1'), winRate: 0.45, scoreDiff: -1.0, prior: 0.25 }
  ], { mode: 'prefer', ghostPlies: 4 });
  assert.equal(cls.isBrilliant, true);
  assert.equal(cls.badge, '!!');
  assert.equal(cls.tag, 'double_atari_brilliant');
  assert.ok(cls.ghostPath.length >= 1);
});

test('GoBrilliant curated setups are all valid 9x9 states with legal hint moves', () => {
  assert.ok(B.BRILLIANT_SETUPS.length >= 7);
  for (const s of B.BRILLIANT_SETUPS) {
    const st = B.buildSetupState(E, s);
    assert.equal(st.board.length, 81);
    if (s.hintMove) {
      const idx = E.parseCoord(s.hintMove);
      assert.notEqual(idx, null, `${s.id} invalid hintMove`);
      assert.equal(E.getIllegalReason(st, idx), null, `${s.id} hintMove ${s.hintMove} illegal`);
    }
  }
});

test('GoBrilliant ghost path tracks multi-ply sequence & captures cleanly', () => {
  const st = E.createState({ komi: 7.5 });
  const pv = ['E5', 'C5', 'E7', 'G5'].map(c => E.parseCoord(c));
  const path = B.buildGhostPath(E, st, pv, 4, 0);
  assert.equal(path.length, 4);
  assert.equal(path[0].isBrilliant, true);
  assert.equal(path[1].color, E.WHITE);
  assert.equal(path[2].color, E.BLACK);
  assert.equal(B.buildGhostPath(E, st, pv, 0, 0).length, 0);
});

test('GoAI KataGo evaluation returns annotated brilliant fields and supports AI styles', async () => {
  const st = B.buildSetupState(E, B.BRILLIANT_SETUPS.find(s => s.id === 'setup-double-atari-9'));
  const res = await AI.evaluateMovesAsync(st, 3, { timeMs: 250, brilliantMode: 'prefer', ghostPlies: 4 });
  assert.ok(res.length >= 1);
  assert.ok(res[0].brilliant && typeof res[0].brilliant.badge === 'string');

  const mvMag = await AI.chooseMoveAsync(st, 6, { aiStyle: 'magician', neuralEvals: 6, maxTimeMs: 300 });
  assert.ok(mvMag && typeof mvMag.idx === 'number');

  const mvSpar = await AI.chooseMoveAsync(st, 6, { aiStyle: 'sparring', neuralEvals: 6, maxTimeMs: 300 });
  assert.ok(mvSpar && typeof mvSpar.idx === 'number');
});

test('GoClassics includes tagged brilliantPlies in bounds', () => {
  const brItems = Classics.ITEMS.filter(it => Array.isArray(it.brilliantPlies) && it.brilliantPlies.length > 0);
  assert.ok(brItems.length >= 5);
  for (const it of brItems) {
    for (const ply of it.brilliantPlies) {
      assert.ok(ply >= 0 && ply < it.moves.length, `${it.id} brilliantPly ${ply} out of bounds`);
    }
  }
});
