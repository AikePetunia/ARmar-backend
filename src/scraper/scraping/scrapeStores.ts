import pLimit, { type LimitFunction } from "p-limit";
import fs from "fs/promises";
import { scrapeCheerioStore, PAGES_PER_STORE, PAGE_DELAY_MS } from "./cheerioAxiosScraping.ts";
import { fetchScraping } from "./fetchScraping.ts";
import { PlaywrightScraping } from "./playwrightScraping.ts";
import { storesInformation } from "../config/storesInformation.ts";
import { saveProducts, incrementMissing, purgeProducts } from "../db/products.ts";
import { tagProduct } from "../tagging/tagProducts.ts";
import type { ScrapedProduct, StoreConfig } from "../../types/scraper.ts";

// ============
//   Ajustes
// ============
const STORE_CONCURRENCY = 8;
const MAX_FAILED_RATIO_FOR_MISSING = 0.2; // si falló más de este % de páginas, no se aumenta missing: el problema es nuestro, no que el producto dejó de existir
const STORE_TO_TEST: string | string[] | null = null; // ej: "logg" o ["logg", "katech"]. null = todas
const SAVE_DATA_TO_LOCAL = false; // si es true, guarda datos también en ./data como archivo local. Siempre guardamos los datos en la db
const secs = (ms: number) => (ms / 1000).toFixed(1);

type StoreStat = {
	store: string;
	strategy: StoreConfig["strategy"];
	pages: number;
	pagesFailed: number;
	failedStatuses: (number | string)[];
	products: number;
	saved: number;
	seconds: number;
	status: "ok" | "no-products" | "error";
	error: string | null;
	trackMissing: boolean;
	runId: number;
	products_list: ScrapedProduct[];
};

export type ScrapeSummary = ReturnType<typeof buildSummary>;

// entra tienda por tienda, y dentro, categoria por categoria 
export async function scrapeStores({
	only = STORE_TO_TEST,
}: { only?: string | string[] | null } = {}) {
	const startedAt = Date.now();
	const onlyStores = only ? new Set([only].flat()) : null;

	const all = Object.entries(storesInformation);
	const skipped = all.filter(([, c]) => c.disabled);
	let entries = all.filter(([name, c]) => !c.disabled && (!onlyStores || onlyStores.has(name)));
	if (onlyStores && entries.length === 0) throw new Error(`Ninguna tienda habilitada coincide con: ${[...onlyStores]}`);

	console.log(
		`Scraping ${entries.length} stores (${skipped.length} disabled) | ` +
			`${STORE_CONCURRENCY} stores in parallel, ${PAGES_PER_STORE} pages each, ${PAGE_DELAY_MS}ms delay`
	);

	const seen = new Set<string>();
	const storeLimit = pLimit(STORE_CONCURRENCY);
	const playwrightLimit = pLimit(1); // Chromium es pesado
	const stats = await Promise.all(
		entries.map(([name, config]) => storeLimit(() => scrapeOneStore(name, config, seen, playwrightLimit)))
	);

	const allProducts = stats.flatMap((s) => s.products_list);
	if (SAVE_DATA_TO_LOCAL) {
		await fs.mkdir("./data/raw", { recursive: true });
		await fs.writeFile("./data/raw/allProducts.json", JSON.stringify(allProducts, null, 2));
		await fs.writeFile(
			"./data/failedStores.json",
			JSON.stringify(stats.filter((s) => s.status !== "ok").map((s) => s.store), null, 2)
		);
	}

	// Probando tiendas sueltas no se toca missing ni se borra nada
	let deleted: number | null = null;
	if (!onlyStores) {
		// solo si la tienda respondió bien: ahí sí tiene sentido decir "este producto ya no apareció"
		await incrementMissing(
			stats.filter((s) => s.trackMissing).map((s) => ({ store_id: configId(s.store), run_id: s.runId }))
		);
		deleted = await purgeProducts();
	}

	const summary = buildSummary(stats, skipped.length, Date.now() - startedAt, deleted);
	await writeSummary(summary, stats);
	return summary;
}

async function cheerioThenPlaywright(
	storeName: string,
	config: StoreConfig,
	seen: Set<string>,
	runId: number,
	stat: StoreStat,
	playwrightLimit: LimitFunction
) {
	stat.pages = config.pages.length;
	const cheerio = await scrapeCheerioStore(config, seen, runId);
	stat.pagesFailed = cheerio.pagesFailed;
	stat.failedStatuses = cheerio.failedStatuses;

	// si no trajo nada de toda la tienda, se prueban todas las páginas; si no, solo las que fallaron
	const retry = cheerio.products.length === 0 ? config.pages : cheerio.retryable;
	if (retry.length === 0) return cheerio.products;

	console.log(`${storeName}: pruebo Playwright en ${retry.length} páginas`);
	const fallback = await playwrightFallback(config, retry, seen, runId, playwrightLimit);
	stat.pagesFailed -= cheerio.retryable.filter((p) => !fallback.failedPages.includes(p)).length;
	return cheerio.products.concat(fallback.products);
}

async function scrapeOneStore(
	storeName: string,
	config: StoreConfig,
	seen: Set<string>,
	playwrightLimit: LimitFunction
) {
	const started = Date.now();
	const runId = Date.now();
	const stat: StoreStat = {
		store: storeName,
		strategy: config.strategy,
		pages: 0,
		pagesFailed: 0,
		failedStatuses: [],
		products: 0,
		saved: 0,
		seconds: 0,
		status: "ok",
		error: null,
		trackMissing: false,
		runId,
		products_list: [],
	};

	let products: ScrapedProduct[] = [];
	try {
		if (config.strategy === "FETCH" && config.public_fetching_url) {
			stat.pages = 1;
			products = (await fetchScraping(config, runId)) ?? [];
			if (products.length === 0) {
				console.log(`${storeName}: fetch sin productos, pruebo Cheerio`);
				products = await cheerioThenPlaywright(storeName, config, seen, runId, stat, playwrightLimit);
			}
		} else if (config.strategy === "CHEERIO") {
			products = await cheerioThenPlaywright(storeName, config, seen, runId, stat, playwrightLimit);
			stat.trackMissing =
				products.length > 0 && stat.pagesFailed / Math.max(stat.pages, 1) <= MAX_FAILED_RATIO_FOR_MISSING;
		} else if (config.strategy === "PLAYWRIGHT") {
			stat.pages = config.pages.length;
			products = await playwrightLimit(() =>
				new PlaywrightScraping(config, runId, seen, config.store_url).scrapeProducts()
			);
		}

		products = [...new Map(products.map((p) => [p.listing_id, p])).values()];
		for (const p of products) p.product_tags = tagProduct(p.title_raw, p.source_page_url);
		stat.products = products.length;

		if (products.length === 0) {
			stat.status = "no-products";
		} else {
			if (SAVE_DATA_TO_LOCAL) {
				await fs.writeFile(`./data/raw/${storeName}.json`, JSON.stringify(products, null, 2));
			}
			stat.saved = await saveProducts(products);
		}
	} catch (e) {
		stat.status = "error";
		stat.error = (e as Error)?.message ?? String(e);
	}

	stat.seconds = (Date.now() - started) / 1000;
	stat.products_list = products;
	const failedInfo = stat.pagesFailed ? ` (${stat.pagesFailed} failed: ${stat.failedStatuses.join(",")})` : "";
	console.log(
		`[${stat.status.toUpperCase()}] ${storeName}: pages ${stat.pages}${failedInfo} | ` +
			`products ${stat.products} | saved in DB ${stat.saved} | ${stat.seconds.toFixed(1)}s` +
			(stat.error ? ` | ERROR: ${stat.error}` : "")
	);
	return stat;
}

// si falla fetch -> usa cheerio, si falla cheerio -> usa playwright, ya si falla playwright, realmente la pagina esta mal. 
async function playwrightFallback(
	config: StoreConfig,
	pages: string[],
	seen: Set<string>,
	runId: number,
	playwrightLimit: LimitFunction
) {
	return playwrightLimit(async () => {
		const scraper = new PlaywrightScraping({ ...config, pages }, runId, seen, config.store_url, { rawHref: true });
		const products = await scraper.scrapeProducts();
		return { products, failedPages: scraper.failedPages };
	});
}

const configId = (storeName: string) => storesInformation[storeName].store_id;

// just info dump.

function buildSummary(
	stats: StoreStat[],
	disabledCount: number,
	ms: number,
	deleted: number | null
) {
	const sum = (k: "pages" | "pagesFailed" | "products" | "saved") => stats.reduce((a, s) => a + (s[k] || 0), 0);
	return {
		stores: stats.length,
		disabled: disabledCount,
		storesOk: stats.filter((s) => s.status === "ok").length,
		storesNoProducts: stats.filter((s) => s.status === "no-products").length,
		storesError: stats.filter((s) => s.status === "error").length,
		pages: sum("pages"),
		pagesFailed: sum("pagesFailed"),
		products: sum("products"),
		saved: sum("saved"),
		deleted,
		badStores: stats.filter((s) => s.status !== "ok").map((s) => `${s.store} (${s.status})`),
		seconds: ms / 1000,
	};
}

async function writeSummary(s: ScrapeSummary, stats: StoreStat[]) {
	console.log("\n================ SUMMARY ================");
	console.log(
		`stores: ${s.storesOk} ok, ${s.storesNoProducts} without products, ${s.storesError} errors (${s.disabled} disabled)\n` +
			`pages: ${s.pages} (${s.pagesFailed} failed)\n` +
			`products scraped: ${s.products} | upserted in DB: ${s.saved} | purged: ${s.deleted ?? "?"}\n` +
			`total time: ${secs(s.seconds * 1000)}s (${(s.seconds / 60).toFixed(1)} min)`
	);
	const bad = stats.filter((x) => x.status !== "ok");
	if (bad.length) console.log("stores to look at:", bad.map((x) => `${x.store}(${x.status})`).join(", "));

	if (process.env.GITHUB_STEP_SUMMARY) {
		const rows = [...stats]
			.sort((a, b) => b.seconds - a.seconds)
			.map(
				(x) =>
					`| ${x.store} | ${x.status} | ${x.pages} | ${x.pagesFailed} | ${x.products} | ${x.saved} | ${x.seconds.toFixed(0)} |`
			)
			.join("\n");
		const md =
			`## Scrape summary\n\n` +
			`**${s.products}** products scraped, **${s.saved}** upserted in DB, ${s.pagesFailed}/${s.pages} pages failed, ` +
			`${(s.seconds / 60).toFixed(1)} min.\n\n` +
			`| store | status | pages | failed | products | saved | seconds |\n|---|---|---|---|---|---|---|\n${rows}\n`;
		await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, md);
	}
}
