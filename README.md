# PALM · Perceptual Reasoning Trainer

A mobile-first, offline-capable Progressive Web App (PWA) for **Perceptual and Adaptive Learning (PALM)** across five analytical and clinical/systems reasoning domains:

1. **Signal vs. Null** — Visual data literacy (Real Signal, Pure Noise, Outlier-Driven, Warped Axis, Simpson's Paradox, Denominator Trap).
2. **Multi-Rep Imposter** — Cross-representation fluency across equations, curve plots, derivative plots (`dy/dx`), and numeric tables.
3. **Causal Trap** — Structural DAG auditing backed by a deterministic Bayes-Ball d-separation solver (Valid, Open Confounder, Collider Bias / M-bias, Mediator Blocked, Reverse / Descendant Bias).
4. **Fast Bayes** — Rapid probabilistic calibration on a piecewise log-odds slider with 2×2 proportional-area Eikosogram feedback.
5. **Study & System Bias** — Clinical study & patient-safety forensics (Valid Design, Immortal Time, Regression to the Mean, Lead / Length Bias, Latent Safety Trap) using shared visual templates so chart geometry never leaks the answer.

## Key Features
- **Adaptive Sequencing (ARTS + SDT)**: Implements Adaptive Response-Time-based Sequencing (Mettler, Massey, & Kellman) with Signal Detection Theory false-alarm recurrence boosting, Hautus log-linear $d' \ge 2.0$ mastery retirement, 3-up/1-down fluency-gated difficulty staircases ($\theta \in [0, 1]$), and cross-session spaced decay (`1d → 3d → 7d → 14d → 30d`).
- **Remembers Where You Left Off**: Local-first IndexedDB persistence automatically saves every trial, active mid-sprint checkpoint (including on iOS Safari backgrounding), and full one-click JSON backup/restore.
- **Clinical & Safety / Mixed / Abstract Framing**: Toggleable framing keeps perceptual drills varied and directly applicable to clinical research, biostatistics, and systems safety.
- **iPhone Portrait Ergonomics**: Fixed `100dvh` zero-scroll active sprint viewport, `viewport-fit=cover` safe-area support, `>= 48px` thumb-zone controls, Okabe-Ito colorblind-safe palette, and Light / Dark / Amber Night themes.

## Install on iPhone
1. Open the deployed GitHub Pages URL in Safari on iPhone:
   `https://sanjiv999.github.io/perceptual-reasoning-trainer/`
2. Tap **Share → Add to Home Screen**.
3. Launch from your Home Screen for full-screen, offline-capable sessions.

## Development & Verification
```bash
npm install
npm test        # Bayes-Ball d-sep, ARTS scheduler simulation, 500-trial leakage audit
npm run build   # Type-check + offline PWA production bundle
npm run dev     # Local dev server
```
