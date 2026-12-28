'use strict';

// 9x9 Go Brilliant Move Classifier, Ghost-Stone Multi-Ply Preview,
// Tactical Tension Heuristic (for Sparring AI), Curated Brilliant Setups, and Local Collection.
const GoBrilliant = (() => {
  const COLLECTION_KEY = 'go-9x9-brilliant.collection';

  const AI_STYLES = ['normal', 'magician', 'sparring'];
  const EVAL_MODES = ['off', 'prefer', 'active', 'romantic'];

  function validAiStyle(v) {
    return AI_STYLES.includes(v) ? v : 'normal';
  }

  function validEvalMode(v) {
    return EVAL_MODES.includes(v) ? v : 'prefer';
  }

  // Analyze Go-specific tactical geometry for playing `idx` in `state`.
  function analyzeGoTactics(E, state, idx) {
    const out = {
      isCapture: false,
      capturedCount: 0,
      isThrowIn: false,
      isDoubleAtari: false,
      isAtari: false,
      isKo: false,
      isEscapeSave: false,
      isVitalEye: false,
      myLibertiesAfter: 0,
      enemyGroupsInAtari: 0
    };
    if (idx === E.PASS || idx < 0 || idx >= E.CELLS) return out;
    if (E.getIllegalReason(state, idx) !== null) return out;

    const me = state.turn;
    const opp = E.opponent(me);
    const nbs = E.NEIGHBORS[idx];

    // Pre-move checks: adjacent friendly endangered groups & enemy neighbor count
    let friendlyEndangered = false;
    let enemyAdjCount = 0;
    const preOppRoots = new Set();
    for (let i = 0; i < nbs.length; i++) {
      const nb = nbs[i];
      const v = state.board[nb];
      if (v === me) {
        const libs = E.countLiberties(state.board, nb, 3);
        if (libs <= 2) friendlyEndangered = true;
      } else if (v === opp) {
        enemyAdjCount++;
        const grp = E.getGroup(state.board, nb);
        if (grp.stones.length > 0) preOppRoots.add(Math.min(...grp.stones));
      }
    }

    const sim = E.cloneState(state);
    const res = E.applyMoveIdx(sim, idx);
    if (!res.ok) return out;

    const capLen = res.captured ? res.captured.length : 0;
    out.isCapture = capLen > 0;
    out.capturedCount = capLen;
    out.isKo = sim.koPoint >= 0;

    const myGroup = E.getGroup(sim.board, idx);
    out.myLibertiesAfter = myGroup.liberties.length;

    // Check enemy groups put into atari (1 liberty) after this move
    const atariRoots = new Set();
    for (let i = 0; i < nbs.length; i++) {
      const nb = nbs[i];
      if (sim.board[nb] === opp) {
        const grp = E.getGroup(sim.board, nb);
        if (grp.liberties.length === 1) {
          atariRoots.add(Math.min(...grp.stones));
        }
      }
    }
    out.enemyGroupsInAtari = atariRoots.size;
    out.isAtari = atariRoots.size >= 1;
    out.isDoubleAtari = atariRoots.size >= 2;

    // Throw-in / snapback sacrifice: placed stone leaves own group in 1 liberty (self-atari)
    // while threatening enemy stones or eye space
    if (out.myLibertiesAfter === 1 && (enemyAdjCount >= 2 || out.isAtari || out.isCapture)) {
      out.isThrowIn = true;
    }

    // Escape / save endangered friendly group
    if (friendlyEndangered && (out.myLibertiesAfter >= 3 || out.isCapture || out.isAtari)) {
      out.isEscapeSave = true;
    }

    // Vital eye / nakade point: surrounded by >= 3 enemy stones or >= 2 separate enemy groups
    if (enemyAdjCount >= 3 || preOppRoots.size >= 2) {
      out.isVitalEye = true;
    }

    return out;
  }

  // Build multi-ply ghost-stone preview sequence along PV moves.
  function buildGhostPath(E, state, pvIdxs, maxPlies = 4, brilliantPlyIdx = 0) {
    const cap = Math.max(0, Math.min(4, Number(maxPlies) || 0));
    if (cap === 0 || !Array.isArray(pvIdxs) || pvIdxs.length === 0) return [];
    const sim = E.cloneState(state);
    const steps = [];
    for (let i = 0; i < pvIdxs.length && steps.length < cap; i++) {
      const idx = pvIdxs[i];
      if (typeof idx !== 'number') break;
      const color = sim.turn;
      if (idx !== E.PASS && E.getIllegalReason(sim, idx) !== null) break;
      const res = E.applyMoveIdx(sim, idx);
      if (!res.ok) break;
      steps.push({
        ply: steps.length + 1,
        idx,
        r: idx === E.PASS ? -1 : Math.floor(idx / E.SIZE),
        c: idx === E.PASS ? -1 : idx % E.SIZE,
        color,
        pass: idx === E.PASS,
        captured: res.captured ? res.captured.slice() : [],
        isBrilliant: steps.length === brilliantPlyIdx
      });
      if (sim.status !== 'playing') break;
    }
    return steps;
  }

  // Classify a single candidate move for Go brilliance (!! / ◇ / ⚠).
  function classifyCandidate(E, state, cand, allCands, opts = {}) {
    const mode = validEvalMode(opts.mode || 'prefer');
    if (cand.pass || cand.idx === E.PASS) {
      return {
        isBrilliant: false,
        badge: '',
        tag: '',
        score: 0,
        ghostPath: [],
        tactics: null
      };
    }

    const best = allCands[0] || cand;
    const second = allCands.find(x => x.idx !== cand.idx) || null;
    const wrLoss = Math.max(0, (best.winRate || 0.5) - (cand.winRate || 0.5));
    const scoreLoss = Math.max(0, (best.scoreDiff || 0) - (cand.scoreDiff || 0));
    const wrGap = second ? (cand.winRate - second.winRate) : 0;
    const scoreGap = second ? (cand.scoreDiff - second.scoreDiff) : 0;
    const prior = typeof cand.prior === 'number' ? cand.prior : 0.25;
    const tactics = cand.tactics || analyzeGoTactics(E, state, cand.idx);
    const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.idx];
    const ghostPlies = opts.ghostPlies === undefined ? 4 : opts.ghostPlies;

    // Never call a blunder brilliant (hard safety floor)
    const isNearBest = wrLoss <= 0.035 && scoreLoss <= 1.6;
    const isTopCandidate = cand.idx === best.idx || isNearBest;

    // Compute "surprise" (low policy prior yet top MCTS evaluation — Move 37 / Move 78 principle)
    const isCounterIntuitive = prior <= 0.14;
    const isVerySurprising = prior <= 0.08;
    const isUnique = wrGap >= 0.075 || scoreGap >= 2.4;

    let tag = '';
    let badge = '';
    let isBrilliant = false;
    let score = 0;

    if (isTopCandidate && (cand.winRate >= 0.18 || isUnique)) {
      if (tactics.isThrowIn && (tactics.isAtari || tactics.isVitalEye || isUnique || pv.length >= 2)) {
        tag = 'snapback_brilliant';
        badge = '!!';
        isBrilliant = true;
        score = 96;
      } else if (tactics.isDoubleAtari) {
        tag = 'double_atari_brilliant';
        badge = '!!';
        isBrilliant = true;
        score = 94;
      } else if (tactics.isKo && (isUnique || isCounterIntuitive)) {
        tag = 'ko_brilliant';
        badge = '!!';
        isBrilliant = true;
        score = 90;
      } else if ((tactics.isEscapeSave && (wrGap >= 0.05 || scoreGap >= 1.8)) || (wrGap >= 0.11 || scoreGap >= 3.2)) {
        tag = 'miracle_save';
        badge = '!!';
        isBrilliant = true;
        score = 92;
      } else if (isCounterIntuitive && (tactics.isVitalEye || tactics.isAtari || tactics.isCapture || isUnique)) {
        tag = 'tesuji_brilliant';
        badge = '!!';
        isBrilliant = true;
        score = 91;
      } else if (isVerySurprising && (cand.idx === best.idx) && state.history.length >= 4) {
        tag = 'quiet_brilliant';
        badge = '!!';
        isBrilliant = true;
        score = 88;
      }
    }

    // Active / Romantic setup & romantic venture modes (strict dual winRate + scoreLead budget)
    if (!isBrilliant && (mode === 'active' || mode === 'romantic')) {
      const maxWrLoss = mode === 'romantic' ? 0.11 : 0.055;
      const maxScoreLoss = mode === 'romantic' ? 4.2 : 2.2;
      const throwsWin = (best.winRate >= 0.72 && cand.winRate < 0.52);
      const deadLoss = cand.winRate < 0.14;
      const hasTacticalSpark = tactics.isThrowIn || tactics.isDoubleAtari || tactics.isAtari ||
        tactics.isVitalEye || tactics.isKo || isCounterIntuitive;

      if (!throwsWin && !deadLoss && wrLoss <= maxWrLoss && scoreLoss <= maxScoreLoss && hasTacticalSpark) {
        if (mode === 'romantic' && (wrLoss > 0.045 || scoreLoss > 1.8)) {
          tag = 'trap_brilliant';
          badge = '⚠';
          score = 72;
        } else {
          tag = 'setup_brilliant';
          badge = '◇';
          score = 78;
        }
      }
    }

    const showGhost = (isBrilliant || badge === '◇' || badge === '⚠') && mode !== 'off';
    const ghostPath = showGhost ? buildGhostPath(E, state, pv, ghostPlies, 0) : [];

    return {
      isBrilliant,
      badge,
      tag,
      score,
      wrLoss: Math.round(wrLoss * 1000) / 1000,
      scoreLoss: Math.round(scoreLoss * 10) / 10,
      prior: Math.round(prior * 1000) / 1000,
      ghostPath,
      tactics
    };
  }

  // Re-order evaluation candidates according to the user's brilliant mode while keeping objective best visible.
  function annotateAndOrder(E, state, candidates, opts = {}) {
    const mode = validEvalMode(opts.mode || 'prefer');
    const ghostPlies = opts.ghostPlies === undefined ? 4 : opts.ghostPlies;
    const enriched = candidates.map(c => {
      const tactics = analyzeGoTactics(E, state, c.idx);
      return { ...c, tactics };
    });
    const annotated = enriched.map(c => ({
      ...c,
      brilliant: classifyCandidate(E, state, c, enriched, { mode, ghostPlies })
    }));

    if (mode === 'off') {
      return annotated;
    }

    // Sort priority: brilliant !! first (if near-best), then active/romantic setups if requested, preserving objective best
    const bestIdx = annotated[0] ? annotated[0].idx : -1;
    const ordered = annotated.slice().sort((a, b) => {
      const aPri = a.brilliant.isBrilliant ? 3 : (a.brilliant.badge === '◇' ? 2 : (a.brilliant.badge === '⚠' ? 1 : 0));
      const bPri = b.brilliant.isBrilliant ? 3 : (b.brilliant.badge === '◇' ? 2 : (b.brilliant.badge === '⚠' ? 1 : 0));
      if (mode === 'prefer') {
        if ((aPri === 3) !== (bPri === 3)) return bPri - aPri;
      } else if (mode === 'active' || mode === 'romantic') {
        if (aPri !== bPri) return bPri - aPri;
      }
      return (b.visits || 0) - (a.visits || 0) || (b.winRate || 0) - (a.winRate || 0);
    });

    // Tag objective best so UI can always show comparison when a romantic/setup move is promoted
    for (const c of ordered) {
      c.isObjectiveBest = c.idx === bestIdx;
    }
    return ordered;
  }

  // Measure tactical contact tension on the board (used by Sparring AI to invite brilliant fights).
  function tacticalTension(E, state) {
    let contactPairs = 0;
    let lowLibGroups = 0;
    let stoneCount = 0;
    const seen = new Uint8Array(E.CELLS);

    for (let i = 0; i < E.CELLS; i++) {
      const v = state.board[i];
      if (v === E.EMPTY) continue;
      stoneCount++;
      const nbs = E.NEIGHBORS[i];
      for (let k = 0; k < nbs.length; k++) {
        const nb = nbs[k];
        if (nb > i && state.board[nb] !== E.EMPTY && state.board[nb] !== v) {
          contactPairs++;
        }
      }
      if (!seen[i]) {
        const grp = E.getGroup(state.board, i);
        for (let j = 0; j < grp.stones.length; j++) seen[grp.stones[j]] = 1;
        if (grp.liberties.length <= 2) lowLibGroups++;
      }
    }
    return contactPairs * 2 + lowLibGroups * 5 + Math.min(10, Math.floor(stoneCount / 4));
  }

  // Curated 9x9 Brilliant Setups (available inside Endgame Setup bar for instant sparring / practice)
  const BRILLIANT_SETUPS = [
    {
      id: 'setup-snapback-9',
      komi: 7.5,
      turn: 1,
      black: ['A7', 'B7', 'C8', 'C9', 'D9'],
      white: ['A8', 'B8', 'B9', 'C7', 'D7', 'D8'],
      hintMove: 'A9',
      title: {
        en: '!! Corner Snapback (Uttegaeshi)',
        'zh-TW': '!! 邊角倒撲棄子反提',
        'zh-CN': '!! 边角倒扑弃子反提',
        ja: '!! 隅のウッテガエシ妙手'
      }
    },
    {
      id: 'setup-double-atari-9',
      komi: 7.5,
      turn: 1,
      black: ['C5', 'D4', 'G5', 'F4', 'E4'],
      white: ['D5', 'F5', 'E6'],
      hintMove: 'E5',
      title: {
        en: '!! Center Double Atari',
        'zh-TW': '!! 中腹雙打吃手筋',
        'zh-CN': '!! 中腹双打吃手筋',
        ja: '!! 中央の両アタリ'
      }
    },
    {
      id: 'setup-nakade-9',
      komi: 7.5,
      turn: 1,
      white: ['F9', 'F8', 'F7', 'G7', 'H7', 'J7'],
      black: ['E9', 'E8', 'E7', 'E6', 'F6', 'G6', 'H6', 'J6', 'G9'],
      hintMove: 'H8',
      title: {
        en: '!! Bulky-Five Nakade Kill',
        'zh-TW': '!! 刀把五點殺聚殺',
        'zh-CN': '!! 刀把五点杀聚杀',
        ja: '!! 五目ナカデの急所'
      }
    },
    {
      id: 'setup-straight-three-9',
      komi: 7.5,
      turn: 1,
      white: ['A8', 'B8', 'C8', 'D8', 'D9'],
      black: ['A7', 'B7', 'C7', 'D7', 'E7', 'E8', 'E9'],
      hintMove: 'B9',
      title: {
        en: '!! Vital Point of Straight Three',
        'zh-TW': '!! 直三急所一點殺',
        'zh-CN': '!! 直三急所一点杀',
        ja: '!! 直三の急所一撃'
      }
    },
    {
      id: 'setup-make-two-eyes-9',
      komi: 7.5,
      turn: 1,
      black: ['A7', 'B7', 'C7', 'C8', 'C9'],
      white: ['A6', 'B6', 'C6', 'D6', 'D7', 'D8', 'D9'],
      hintMove: 'B8',
      title: {
        en: '!! Corner Life: Split Two Eyes',
        'zh-TW': '!! 角地做活：唯一急所',
        'zh-CN': '!! 角地做活：唯一急所',
        ja: '!! 隅の生き・二眼の急所'
      }
    },
    {
      id: 'setup-geta-net-9',
      komi: 7.5,
      turn: 1,
      black: ['D5', 'E6', 'F4', 'C4'],
      white: ['E5', 'D6', 'E4', 'F5'],
      hintMove: 'F6',
      title: {
        en: '!! Loose Net (Geta) Trap',
        'zh-TW': '!! 輕靈枷吃（門吃）',
        'zh-CN': '!! 轻灵枷吃（门吃）',
        ja: '!! ゲタの封鎖手筋'
      }
    },
    {
      id: 'setup-crosscut-fight-9',
      komi: 7.5,
      turn: 1,
      black: ['E5', 'D6', 'E4', 'C6', 'G5'],
      white: ['E6', 'D5', 'D7', 'C7', 'F6'],
      hintMove: 'F5',
      title: {
        en: '!! Crosscut Sparring Battle',
        'zh-TW': '!! 扭十字中腹激戰（陪練起手）',
        'zh-CN': '!! 扭十字中腹激战（陪练起手）',
        ja: '!! 切り違い中盤戦（実戦スパーリング）'
      }
    },
    {
      id: 'setup-standard-opening-9',
      komi: 7.5,
      turn: 1,
      black: [],
      white: [],
      hintMove: '',
      title: {
        en: 'Standard Empty 9×9 Board',
        'zh-TW': '標準空盤（9×9 開局）',
        'zh-CN': '标准空盘（9×9 开局）',
        ja: '標準9路空盤'
      }
    }
  ];

  function buildSetupState(E, setup) {
    const board = new Uint8Array(E.CELLS);
    for (const c of (setup.black || [])) {
      const idx = E.parseCoord(c);
      if (idx !== null && idx >= 0) board[idx] = E.BLACK;
    }
    for (const c of (setup.white || [])) {
      const idx = E.parseCoord(c);
      if (idx !== null && idx >= 0) board[idx] = E.WHITE;
    }
    return E.createState({
      board,
      turn: setup.turn === 2 ? E.WHITE : E.BLACK,
      komi: typeof setup.komi === 'number' ? setup.komi : 7.5
    });
  }

  // Local collection of user-saved brilliant positions (direct storage calls only for archive isolation)
  function loadCollection() {
    try {
      const raw = localStorage.getItem(COLLECTION_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.slice(0, 30) : [];
    } catch {
      return [];
    }
  }

  function saveToCollection(entry) {
    try {
      const list = loadCollection();
      const item = {
        id: 'saved-' + Date.now().toString(36),
        title: String(entry.title || 'My Brilliant').slice(0, 60),
        turn: entry.turn === 2 ? 2 : 1,
        komi: typeof entry.komi === 'number' ? entry.komi : 7.5,
        black: Array.isArray(entry.black) ? entry.black : [],
        white: Array.isArray(entry.white) ? entry.white : [],
        move: String(entry.move || ''),
        tag: String(entry.tag || ''),
        savedAt: new Date().toISOString().slice(0, 10)
      };
      list.unshift(item);
      localStorage.setItem(COLLECTION_KEY, JSON.stringify(list.slice(0, 30)));
      return item;
    } catch {
      return null;
    }
  }

  return {
    AI_STYLES,
    EVAL_MODES,
    BRILLIANT_SETUPS,
    validAiStyle,
    validEvalMode,
    analyzeGoTactics,
    buildGhostPath,
    classifyCandidate,
    annotateAndOrder,
    tacticalTension,
    buildSetupState,
    loadCollection,
    saveToCollection
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = GoBrilliant;
}
