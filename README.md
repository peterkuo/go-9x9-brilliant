# 9×9 Go Brilliant（9 路圍棋妙手大師）

Offline-ready 9×9 Weiqi / Baduk brilliant-move studio powered by official **KataGo v8 `b6c96`** neural network weights (1.96 MB FP16, 100% local in-browser, MIT License). No uncalibrated ELO or dan claims are made; actual playing strength depends on search budget and device CPU.

## Key Features
- **AI Brilliant Styles**: Choose between **Standard**, **Magician (`!!`)**, or **Sparring** (invites high-tension contact fights with optional progressive hints; alert defaults to OFF; switches to strongest defense once you land a `!!`).
- **Brilliant Evaluation & Multi-Ply Ghost Stones**: Toggle `◎ Evaluate` and switch between **Best only**, **`!!` Prefer brilliant**, **`◇` Active setup**, and **`⚠` Romantic venture**, with translucent numbered ghost stones (`①②③④`) illustrating how the next 2–4 plies unfold.
- **Curated Setups & Classics**: Load curated 9×9 snapback, double-atari, nakade, and fighting setups directly inside **Endgame Setup**, or replay annotated brilliant games & tsumego in **Study Mode** (`!! Brilliant` tab & `!! Jump to brilliant`).
- **Full Go Rules & Portability**: Chinese Area Scoring (Tromp-Taylor), configurable Komi (0 / 5.5 / 6.5 / 7.5), Simple Ko + Positional Superko, SGF import/export, QR & PNG board sharing, P2P rooms, 18 languages, and single-file `offline.html`.

## Verification
```powershell
node tools/offline.mjs
node --test tools/verify.mjs tests/go-9x9-brilliant.test.mjs
```
