import { scrapeStores } from "./scraping/scrapeStores.mjs";

const summary = await scrapeStores();
// exit code 1 => el job de GitHub queda en rojo
if (summary.saved === 0 || summary.storesError > 0) process.exitCode = 1;
