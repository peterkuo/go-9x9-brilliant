# Handoff — `go-9x9-brilliant` (9 路圍棋妙手大師)

- **狀態**：`v001` 首發本機開發、硬防線驗收與獨立評審團 2.1 複驗完成，**待 GH 發布員單線建倉、推送、啟用 GitHub Pages 並投遞 `directory-queue`**。
- **核心技術**：官方 KataGo v8 `b6c96` FP16（1.96 MB，MIT 授權，純本機瀏覽器推論）＋ `GoBrilliant`（Policy-vs-MCTS 反直覺落差與圍棋戰術幾何判定、多步編號虛影棋子、魔術師／陪練 AI、8 組精選妙手起手、名局 `!!` 專區與跳轉）。
- **驗證紀錄**：
  - `node tools/offline.mjs`：已重建單檔 `offline.html`
  - `node --test tools/verify.mjs tests/go-9x9-brilliant.test.mjs`：18/18 PASS（含零殘留 `go-9x9-master` slug 回歸測試）
  - `node ../webapp-kit/tools/test-profile.mjs . --require-confirmed`：PASS
  - `node ../webapp-kit/tools/stability-lint.mjs . --strict`：0 error(s), 0 warn(s)
  - `node ../webapp-kit/tools/stability-smoke.mjs .`：8/8 gates PASS
  - 獨立評審團 2.1 複驗：PASS（≥ 90 分，零 P0/P1）
- **下一步（交 GH 發布員）**：
  1. 建立公開倉 `peterkuo/go-9x9-brilliant` 並推送 `main`
  2. 啟用 GitHub Pages（`https://peterkuo.github.io/go-9x9-brilliant/`）
  3. 投遞 `directory-queue` 登記至 `webApps` 總目錄
