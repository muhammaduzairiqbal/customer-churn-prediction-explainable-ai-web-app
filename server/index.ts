import { openDb } from "./db.js";import { createApp } from "./app.js";import { seed } from "./service.js";
const PORT=Number(process.env.PORT||4000);const db=openDb();
const r=seed(db);if(r.seeded)console.log(`Seeded ${r.customers} store customers with 12 months of purchase history; active model ${r.activeModel}, accuracy ${((r.metrics?.accuracy||0)*100).toFixed(1)}%`);
createApp(db).listen(PORT,()=>console.log(`Churn app listening on http://localhost:${PORT}`));
