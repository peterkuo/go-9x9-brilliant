'use strict';

// go-9x9-brilliant Grandmaster Brilliant AI Engine:
// - L1..L5: Inherits calibrated lightweight MCTS+RAVE engine (GoLiteAI from lite-ai.js) for instant response
//   and 100% consistent beginner-to-expert progression, enhanced with Brilliant style (magician/sparring).
// - L6 ("Grandmaster") & "Evaluate": Full KataGo v8 b6c96 neural network PUCT MCTS + exact Value/ScoreLead
//   + 9x9 Ownership dead-stone estimation + GoBrilliant policy-surprise & multi-ply ghost stone analysis!
const GoAI = (() => {
  const E = typeof GoEngine !== 'undefined' ? GoEngine : require('./engine.js');
  const Lite = typeof GoLiteAI !== 'undefined' ? GoLiteAI : require('./lite-ai.js');
  const Net = typeof KataGoNet !== 'undefined' ? KataGoNet : require('./vendor/katago/katago-net.js');
  const B = typeof GoBrilliant !== 'undefined' ? GoBrilliant : require('./brilliant.js');

  const CELLS = E.CELLS;
  const SIZE = E.SIZE;
  const PASS = E.PASS;

  let loadPromise = null;

  async function ensureModelLoaded() {
    if (Net.isLoaded()) return true;
    if (loadPromise) return loadPromise;

    loadPromise = (async () => {
      // 1. Embedded offline base64 weights (for single-file offline.html)
      if (typeof window !== 'undefined' && typeof window.__KATAGO_B6C96_B64 === 'string') {
        const bin = atob(window.__KATAGO_B6C96_B64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        Net.loadFromArrayBuffer(bytes.buffer);
        return true;
      }
      // 2. Node.js headless environment
      if (typeof process !== 'undefined' && process.versions && process.versions.node && typeof fetch === 'function' && typeof window === 'undefined') {
        const fs = require('node:fs');
        const path = require('node:path');
        const p = path.resolve(__dirname, 'vendor/katago/kata1-b6c96.fp16.bin');
        const buf = fs.readFileSync(p);
        Net.loadFromArrayBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
        return true;
      }
      // 3. Browser fetch from local vendor/
      const res = await fetch('./vendor/katago/kata1-b6c96.fp16.bin');
      if (!res.ok) throw new Error('Failed to load KataGo weights: ' + res.status);
      const ab = await res.arrayBuffer();
      Net.loadFromArrayBuffer(ab);
      return true;
    })().catch(err => {
      loadPromise = null;
      throw err;
    });

    return loadPromise;
  }

  // Deterministic KataGo PUCT Neural MCTS (runs N neural net evaluations)
  // Invariant: every node stores valueSum/scoreSum from the perspective of the player
  // who JUST MOVED to reach that node (i.e. opponent of the side-to-move at that node).
  function runNeuralMCTS(state, numEvals, maxTimeMs = 950) {
    const t0 = Date.now();
    const rootOut = Net.evaluate(E, state);

    const root = {
      move: PASS,
      parent: null,
      visits: 1,
      valueSum: 1 - rootOut.winRate,
      scoreSum: -rootOut.scoreLead,
      prior: 1,
      children: []
    };

    // Expand root with top legal policy moves
    const legal = [];
    for (let i = 0; i < CELLS; i++) {
      if (rootOut.policyProbs[i] > 0.002 && E.getIllegalReason(state, i) === null) {
        legal.push({ idx: i, p: rootOut.policyProbs[i] });
      }
    }
    if (rootOut.policyProbs[81] > 0.002 || legal.length === 0) {
      legal.push({ idx: PASS, p: Math.max(0.001, rootOut.policyProbs[81]) });
    }
    legal.sort((a, b) => b.p - a.p || a.idx - b.idx);
    const rootTop = legal.slice(0, 16);
    let pSum = 0;
    for (const m of rootTop) pSum += m.p;
    for (const m of rootTop) {
      root.children.push({
        move: m.idx,
        parent: root,
        visits: 0,
        valueSum: 0,
        scoreSum: 0,
        prior: m.p / (pSum || 1),
        children: null
      });
    }

    const C_PUCT = 1.25;

    for (let iter = 1; iter < numEvals; iter++) {
      if (maxTimeMs && Date.now() - t0 >= maxTimeMs) break;

      const simState = E.cloneState(state);
      let node = root;

      // Selection
      while (node.children && node.children.length > 0 && simState.status === 'playing') {
        const sqrtN = Math.sqrt(node.visits);
        // node.valueSum/visits is from the opponent of simState.turn, so invert for current mover's FPU
        const parentWinForMover = node.visits > 0 ? (1 - node.valueSum / node.visits) : 0.5;
        const fpu = Math.max(0.05, parentWinForMover - 0.18);
        let best = null;
        let bestScore = -1e9;
        for (let i = 0; i < node.children.length; i++) {
          const ch = node.children[i];
          const q = ch.visits > 0 ? (ch.valueSum / ch.visits) : fpu;
          const u = C_PUCT * ch.prior * sqrtN / (1 + ch.visits);
          const sc = q + u;
          if (sc > bestScore) {
            bestScore = sc;
            best = ch;
          }
        }
        if (!best) break;
        const res = E.applyMoveIdx(simState, best.move);
        if (!res.ok) {
          node.children = node.children.filter(c => c !== best);
          continue;
        }
        node = best;
      }

      // Leaf evaluation
      let leafWinForMover, leafScoreForMover;
      if (simState.status !== 'playing') {
        const sc = E.computeAreaScore(simState.board, null, simState.komi);
        const curIsBlack = simState.turn === E.BLACK;
        const myDiff = curIsBlack ? sc.diff : -sc.diff;
        leafWinForMover = myDiff > 0 ? 1 : (myDiff < 0 ? 0 : 0.5);
        leafScoreForMover = myDiff;
      } else {
        const out = Net.evaluate(E, simState);
        leafWinForMover = out.winRate;
        leafScoreForMover = out.scoreLead;

        // Expand leaf
        const kids = [];
        for (let i = 0; i < CELLS; i++) {
          if (out.policyProbs[i] > 0.01 && E.getIllegalReason(simState, i) === null) {
            kids.push({ idx: i, p: out.policyProbs[i] });
          }
        }
        if (out.policyProbs[81] > 0.01 || kids.length === 0) {
          kids.push({ idx: PASS, p: Math.max(0.001, out.policyProbs[81]) });
        }
        kids.sort((a, b) => b.p - a.p || a.idx - b.idx);
        const topK = kids.slice(0, 8);
        let ks = 0;
        for (const m of topK) ks += m.p;
        node.children = topK.map(m => ({
          move: m.idx,
          parent: node,
          visits: 0,
          valueSum: 0,
          scoreSum: 0,
          prior: m.p / (ks || 1),
          children: null
        }));
      }

      // Backpropagation (flip perspective at each ply!)
      // leafWinForMover is for simState.turn (the player ABOUT to move at node).
      // node.move was played by opponent(simState.turn), so node's winRate is 1 - leafWinForMover!
      let w = 1 - leafWinForMover;
      let s = -leafScoreForMover;
      let cur = node;
      while (cur !== null) {
        cur.visits++;
        cur.valueSum += w;
        cur.scoreSum += s;
        w = 1 - w;
        s = -s;
        cur = cur.parent;
      }
    }

    function extractPV(startNode, maxPlies = 4) {
      const pv = [];
      let cur = startNode;
      while (cur && pv.length < maxPlies) {
        pv.push(cur.move);
        if (!cur.children || cur.children.length === 0) break;
        let bestChild = null;
        for (let i = 0; i < cur.children.length; i++) {
          const ch = cur.children[i];
          if (!bestChild || ch.visits > bestChild.visits || (ch.visits === bestChild.visits && ch.prior > bestChild.prior)) {
            bestChild = ch;
          }
        }
        if (!bestChild) break;
        cur = bestChild;
      }
      return pv;
    }

    const candidates = root.children
      .map(c => ({
        idx: c.move,
        r: c.move === PASS ? -1 : Math.floor(c.move / SIZE),
        c: c.move === PASS ? -1 : c.move % SIZE,
        pass: c.move === PASS,
        visits: c.visits,
        prior: c.prior,
        winRate: c.visits > 0 ? (c.valueSum / c.visits) : rootOut.winRate,
        scoreDiff: c.visits > 0 ? Math.round((c.scoreSum / c.visits) * 10) / 10 : rootOut.scoreLead,
        pv: extractPV(c, 4)
      }))
      .sort((a, b) => b.visits - a.visits || b.prior - a.prior || a.idx - b.idx);

    // Extend top-3 candidates' PV to up to 4 plies using fast policy rollouts when tree depth < 4
    for (let k = 0; k < Math.min(3, candidates.length); k++) {
      const cand = candidates[k];
      if (cand.pass || cand.pv.length >= 4) continue;
      const sim = E.cloneState(state);
      let ok = true;
      for (const mv of cand.pv) {
        if (!E.applyMoveIdx(sim, mv).ok || sim.status !== 'playing') { ok = false; break; }
      }
      while (ok && cand.pv.length < 4 && sim.status === 'playing') {
        const out = Net.evaluate(E, sim);
        let bestIdx = PASS;
        let bestP = out.policyProbs[81] || 0;
        for (let i = 0; i < CELLS; i++) {
          if (out.policyProbs[i] > bestP && E.getIllegalReason(sim, i) === null) {
            bestP = out.policyProbs[i];
            bestIdx = i;
          }
        }
        if (bestIdx === PASS) break;
        if (!E.applyMoveIdx(sim, bestIdx).ok) break;
        cand.pv.push(bestIdx);
      }
    }

    return { rootOut, candidates };
  }

  function pickStyledMove(state, candidates, aiStyle, verifyBrilliant) {
    if (!candidates.length) return { idx: PASS, r: -1, c: -1, pass: true, winRate: 0.5, scoreDiff: 0 };
    const style = B.validAiStyle(aiStyle);
    if (style === 'normal' || verifyBrilliant) return candidates[0];

    const annotated = B.annotateAndOrder(E, state, candidates.slice(0, 6), {
      mode: style === 'magician' ? 'active' : 'prefer',
      ghostPlies: 0
    });

    if (style === 'magician') {
      const best = candidates[0];
      const magic = annotated.find(c =>
        (c.brilliant.isBrilliant || c.brilliant.badge === '◇') &&
        ((best.winRate - c.winRate) <= 0.045) &&
        ((best.scoreDiff - c.scoreDiff) <= 1.8)
      );
      return magic || best;
    }

    if (style === 'sparring') {
      const best = candidates[0];
      let chosen = best;
      let bestTension = -1;
      for (let i = 0; i < Math.min(5, candidates.length); i++) {
        const c = candidates[i];
        if (c.pass) continue;
        if ((best.winRate - c.winRate) > 0.085 || (best.scoreDiff - c.scoreDiff) > 3.2) continue;
        const sim = E.cloneState(state);
        if (!E.applyMoveIdx(sim, c.idx).ok) continue;
        const tScore = B.tacticalTension(E, sim) + (i > 0 ? 3 : 0);
        if (tScore > bestTension) {
          bestTension = tScore;
          chosen = c;
        }
      }
      return chosen;
    }

    return candidates[0];
  }

  function chooseMove(state, level = 3, opts) {
    const lv = Math.max(1, Math.min(6, Math.round(level || 3)));
    const o = opts || {};
    const style = B.validAiStyle(o.aiStyle);
    if (lv < 6 || !Net.isLoaded()) {
      if (style === 'normal' || o.verifyBrilliant) {
        return Lite.chooseMove(state, lv, o);
      }
      const liteCands = Lite.evaluateMoves(state, 5, { timeMs: lv >= 4 ? 180 : 90, opponentLevel: lv });
      if (!liteCands || !liteCands.length) return Lite.chooseMove(state, lv, o);
      return pickStyledMove(state, liteCands, style, o.verifyBrilliant);
    }
    const evals = o.neuralEvals || 12;
    const { candidates } = runNeuralMCTS(state, evals, o.maxTimeMs || 850);
    return pickStyledMove(state, candidates, style, o.verifyBrilliant);
  }

  async function chooseMoveAsync(state, level = 3, opts) {
    const lv = Math.max(1, Math.min(6, Math.round(level || 3)));
    if (lv < 6) return chooseMove(state, lv, opts);
    await ensureModelLoaded();
    return chooseMove(state, 6, opts);
  }

  function evaluateMoves(state, topK = 5, opts) {
    const o = opts || {};
    const oppLevel = o.opponentLevel || 6;
    const brilliantMode = B.validEvalMode(o.brilliantMode || 'prefer');
    const ghostPlies = o.ghostPlies === undefined ? 4 : o.ghostPlies;

    let raw;
    if (!Net.isLoaded()) {
      raw = Lite.evaluateMoves(state, Math.max(topK, 5), o).map(c => ({
        ...c,
        prior: 0.12,
        pv: [c.idx]
      }));
    } else {
      const evals = o.timeMs >= 800 ? 18 : o.timeMs >= 400 ? 12 : 8;
      const { candidates } = runNeuralMCTS(state, evals, o.timeMs || 850);
      raw = candidates.slice(0, Math.max(topK, 6)).map(c => ({
        idx: c.idx,
        r: c.r,
        c: c.c,
        pass: c.pass,
        visits: c.visits,
        prior: c.prior,
        pv: c.pv,
        rawWinRate: c.winRate,
        winRate: Lite.adjustWinRateForOpponent(c.winRate, oppLevel),
        scoreDiff: c.scoreDiff
      }));
    }

    const annotated = B.annotateAndOrder(E, state, raw, {
      mode: brilliantMode,
      ghostPlies
    });
    return annotated.slice(0, topK);
  }

  async function evaluateMovesAsync(state, topK = 5, opts) {
    await ensureModelLoaded();
    return evaluateMoves(state, topK, opts);
  }

  function estimateDeadStones(state) {
    if (!Net.isLoaded()) return Lite.estimateDeadStones(state);
    const out = Net.evaluate(E, state);
    const dead = new Uint8Array(CELLS);
    const me = state.turn;
    const visited = new Uint8Array(CELLS);
    for (let i = 0; i < CELLS; i++) {
      const v = state.board[i];
      if (v === E.EMPTY || visited[i]) continue;
      const g = E.getGroup(state.board, i);
      let sum = 0;
      for (let k = 0; k < g.stones.length; k++) {
        visited[g.stones[k]] = 1;
        sum += out.ownership[g.stones[k]];
      }
      const avg = sum / g.stones.length;
      // ownership > 0 means belongs to `me`, < 0 means belongs to opponent
      const isDead = (v === me && avg < -0.3) || (v !== me && avg > 0.3);
      if (isDead) {
        for (let k = 0; k < g.stones.length; k++) dead[g.stones[k]] = 1;
      }
    }
    return dead;
  }

  async function estimateDeadStonesAsync(state) {
    try {
      await ensureModelLoaded();
    } catch {
      // Fall back to lightweight dead-stone estimation if weights cannot be loaded
    }
    return estimateDeadStones(state);
  }

  return {
    ensureModelLoaded,
    chooseMove,
    chooseMoveAsync,
    evaluateMoves,
    evaluateMovesAsync,
    estimateDeadStones,
    estimateDeadStonesAsync,
    adjustWinRateForOpponent: Lite.adjustWinRateForOpponent
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = GoAI;
}
