import { openDb } from "./db.js";import { seed } from "./service.js";
const db=openDb();console.log(seed(db,process.argv.includes("--force")));
