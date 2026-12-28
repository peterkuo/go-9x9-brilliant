# 9×9 Go Brilliant (`go-9x9-brilliant`) — Project Guide

- Standalone 9×9 Go Brilliant-move studio derived from `go-9x9-master`, powered by official **KataGo v8 `b6c96`** neural network weights (`vendor/katago/kata1-b6c96.fp16.bin`, 1.96 MB FP16, MIT license) running 100% locally in-browser.
- Features:
  - **Go Brilliant Classifier (`brilliant.js`)**: Combines KataGo Policy Prior vs. MCTS Value surprise (Move 37 / Move 78 principle) with Go tactical geometry (throw-in/snapback `倒撲`, double atari `雙打吃`, ko `劫爭`, vital eye/nakade `急所`, miracle save `唯一活路`) and dual win-rate + score-lead risk budgets.
  - **AI Styles**: Standard / Magician (`!!`) / Sparring (feeds `!!` tactical tension; alert toggle defaults OFF; switches to strongest defense when player lands `!!`).
  - **Player Eval Brilliant Modes**: Best only (`off`) / `!! Prefer brilliant` / `◇ Active setup` / `⚠ Romantic venture` + translucent numbered multi-ply ghost stones (`①②③④`, default 4 plies, configurable 0/2/4).
  - **Curated Setups & Classics**: Curated 9×9 brilliant setups inside Endgame Setup (`擺殘局`) + `!! Brilliant` filter & jump button in Study Mode (`名局打譜`).
- Commands:
  - Build single-file offline HTML: `node tools/offline.mjs`
  - Verify & unit tests: `node --test tools/verify.mjs tests/go-9x9-brilliant.test.mjs`
  - Hard gates: `node ../webapp-kit/tools/test-profile.mjs . --require-confirmed`, `node ../webapp-kit/tools/stability-lint.mjs . --strict`, `node ../webapp-kit/tools/stability-smoke.mjs .`
