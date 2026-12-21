# Customer Churn Prediction & Explainable AI Web App

**RetainIQ** predicts which **store customers** are slowly stopping coming to the store — and explains *why* in plain words, so the store can bring them back before they are gone. Built around **purchase-history tracking**: every customer has a month-by-month timeline (what he bought 3 months ago, last month, this month), and the app keeps **monthly history snapshots** (Month 1, Month 2, Month 3…) that are never overwritten.

Internship project 3 of 6. Standalone — not connected to Projects 1–2.

## What it does

- **Dashboard** — customers tracked, churn rate, high/medium/low-risk counts, revenue at risk per month, model accuracy, customers saved, monthly high-risk trend, top customers at risk, top churn drivers.
- **Data / Upload** — built-in sample data is the main data (600 store customers, 12 months of purchases, seeded automatically). Optional CSV/Excel/JSON upload with **smart column mapping**: the system guesses each column with confidence, shows what it understood, asks only about unsure columns, and remembers the mapping for the same file format.
- **Model Training** — two models compared honestly on held-out customers: **Logistic Regression** vs **Random Forest** (both implemented in pure TypeScript — no Python needed). Accuracy, precision, recall, F1, ROC-AUC, confusion matrix and ROC curve for each; the best-F1 model becomes active.
- **Predict Customer** — describe one customer from his history (sliders/inputs) and get instant risk %, segment, plain-word reasons and a suggested retention offer.
- **Customers at Risk** — all customers sorted by risk, filter by segment, search, export CSV/Excel. Open any customer for his **purchase-history timeline**: visits, spend and categories per month, favourite categories, recent purchases, risk progress over months, reasons, and one-click retention action.
- **Explainability** — global feature importance plus a **what-if simulator** (e.g. bring him back to the store and watch risk fall). Explanations are SHAP-style contributions: risk change in points when a factor is replaced by a typical customer's value, written in plain words ("Last purchase 162 days ago (typical 8) — increases risk").
- **Retention Actions** — suggested offer per risk segment, add actions, track pending → contacted → saved/lost.
- **Reports / History** — monthly snapshots table (customers, churn rate, high/medium risk, revenue at risk, saved, lost, model accuracy), compare any two months, training history, high-risk exports. Retraining or new data never overwrites saved months.
- **Voice / chat assistant** — floating on every screen; manual or assistant, your choice. It performs all tasks by voice (browser speech recognition + spoken replies) or typed chat, asks for confirmation before training/resetting/exporting, and refuses off-topic requests. Examples: *"How many high-risk customers?"*, *"Why is customer 12 high risk?"*, *"Show top 10 at risk"*, *"Train the model"*, *"Show month 3 history"*, *"Compare month 6 and month 12"*, *"What if basket increases by 500?"*, *"Export at-risk list"*.

## Methodology

1. **History first.** Sample customers are generated deterministically with 12 months of purchases (loyal, fading, churned and new patterns). Features are derived **only from purchase history up to a given month**: recency (days since last purchase), recent visits/month, visit trend vs earlier habit, average basket, basket trend, total spent, categories, complaints, discount use, loyalty, distance, tenure. Churn label = stopped coming (no purchase in the final two months), with small label noise.
2. **Models.** Stratified 70/30 train/test split. Logistic regression: standardised features, L2-regularised gradient descent. Random forest: 70 bagged CART trees (Gini, depth ≤ 7, feature subsampling). Metrics are measured on the held-out test set only.
3. **Measured results on the seeded sample data** (420 train / 180 test): Logistic Regression — accuracy 93.9%, precision 100%, recall 75.0%, F1 0.857, ROC-AUC 0.893. Random Forest (active) — accuracy 93.9%, precision 92.3%, recall 81.8%, F1 0.868, ROC-AUC 0.886. Seeded dashboard: 600 customers, 24.3% churn rate, 126 high-risk, Rs 615,353/month revenue at risk.
4. **Explainability.** Model-agnostic contributions (replace one factor with the typical/median value, measure risk change) for per-customer reasons and global importance; what-if recomputes risk live.
5. **Monthly snapshots.** For Months 4–12 the app recomputes features as of that month, scores every customer, and stores an immutable snapshot. Snapshot rows use insert-or-ignore, so history survives retraining and uploads.

## Screens (8)

Dashboard · Data / Upload · Model Training · Predict Customer · Customers at Risk (+ customer timeline) · Explainability · Retention Actions · Reports / History — left sidebar, mobile responsive.

## Technologies

React 18 + TypeScript + Vite · Node/Express + TypeScript + Zod · SQLite (better-sqlite3) · SheetJS (xlsx) for Excel upload/export · Vitest + Supertest · GitHub Actions CI · Docker + docker-compose. ML models are hand-implemented in TypeScript (`server/model.ts`).

## Run it

```bash
npm install
npm run dev          # UI http://localhost:5173, API :4000
# or production:
npm run build && npm start   # http://localhost:4000
# or Docker:
docker compose up --build    # http://localhost:4000
npm test             # test suite
npm run seed -- --force      # reset sample data
```

Sample data, model training and monthly snapshots happen automatically on first run. Configuration via `.env` (see `.env.example`): `PORT`, `DATABASE_PATH`, `MAX_UPLOAD_MB`.

## Honest limits

- Sample data is realistic generated data with known patterns — metrics on a real store's data will differ; upload labelled data (with a churn column) and retrain for real use.
- Voice input needs Chrome + microphone permission; typed chat always works. The assistant is command-based for this project's tasks, not general AI.
- Explanations are contribution estimates vs a typical customer, not causal proof.
- No login/auth or multi-store tenancy yet (single-store local app); scheduler/alerts are future work.
