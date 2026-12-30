// ========================================================
// 2. La opción intermedia
// Obtengo todas las rutas (getStorePaths), luego Axios + Cheerio, entran página por pagina.
// Usado tiendas basadas en: Tiendanube, WooCommerce, Shopify, PrestaShop
// ========================================================

import * as cheerio from "cheerio";
import axios, { type AxiosError } from "axios";
import pLimit from "p-limit";
import { parsePrice, hashCode, joinUrl, pickImageUrl, IMAGE_ATTRIBUTES } from "./utils/utils.ts";
import type { ScrapedProduct, StoreConfig } from "../../types/scraper.ts";
// import { convertImage } from "./utils/convertAndUploadImage.ts";
export const PAGES_PER_STORE = 2;
export const PAGE_DELAY_MS = 500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const scraperClient = axios.create({
	timeout: 30000, // 30 segundos máximo antes de abortar si el server no responde
	headers: {
		"User-Agent": "ARmar/0.1 [https://aike-is-a.dev.ar, discord: aike.milanesa]",
		Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
		"Accept-Language": "es-ES,es;q=0.9",
		Connection: "keep-alive",
	},
});


// scrapea todas las paginas/categorias/urls de una tienda dada.
export async function scrapeCheerioStore(config: StoreConfig, seen: Set<string>, runId: number) {
	const pageLimit = pLimit(PAGES_PER_STORE);
	const pace = { delay: PAGE_DELAY_MS }; // se duplica si la tienda nos responde 429
	const base = config.store_url;

	const scrapePage = async (path: string) => {
		const url = joinUrl(base, path);
		let res = await cheerioAxiosScraping(url, base, config, seen, runId);
		if (res.failed && (res.status === 429 || res.status === 503)) {
			pace.delay = Math.min(pace.delay * 2, 5000);
			await sleep(pace.delay * 2);
			res = await cheerioAxiosScraping(url, base, config, seen, runId);
		}
		await sleep(pace.delay);
		return res;
	};

	const results = await Promise.all(config.pages.map((p) => pageLimit(() => scrapePage(p))));
	const failed = results.filter((r) => r.failed);
	return {
		products: results.flatMap((r) => r.products),
		pagesFailed: failed.length,
		failedStatuses: [...new Set(failed.map((r) => r.status ?? "timeout"))],
		// 404/410: la página no existe, un navegador tampoco la va a encontrar
		retryable: config.pages.filter((_, i) => results[i].failed && ![404, 410].includes(results[i].status!)),
	};
}

// Scrapea una pagina de una categoria. 
export async function cheerioAxiosScraping(
	url: string,
	store_base_url: string,
	config: StoreConfig,
	seen = new Set<string>(),
	runId = Date.now()
): Promise<{ products: ScrapedProduct[]; failed: boolean; status: number | null }> {
	try {
		const response = await scraperClient.get(url);
		const html = response.data;

		const $ = cheerio.load(html);
		const products: ScrapedProduct[] = [];
		const storeId = config.store_id;

		const nodes = $(config.selectors.productWrapper).toArray();

		for (const element of nodes) {
			const titleRaw = $(element).find(config.selectors.title_raw).text().trim();
			const productUrl = $(element).find(config.selectors.product_url).attr("href");

			if (!titleRaw || !productUrl) continue;

			const imgElement = $(element).find(config.selectors.image_url);
			const imageUrl = pickImageUrl(IMAGE_ATTRIBUTES.map((attr) => imgElement.attr(attr)));

			const priceText = $(element).find(config.selectors.price).text().trim();

			const listing_id = `${storeId}_${hashCode(productUrl)}`;
			if (seen.has(listing_id)) continue;

			seen.add(listing_id);

			// const hasImageBool = await convertImage(imageUrl, store_base_url, listing_id);

			products.push({
				listing_id,
				store_id: storeId,
				source_page_url: url,
				product_url: productUrl,
				title_raw: titleRaw,
				image_url: imageUrl,
				has_image: imageUrl.trim() !== "",
				stock_status: true,
				product_tags: [],
				last_price: parsePrice(priceText),
				last_scraped_at: new Date().toISOString(),
				missing: 0,
				last_run_id: runId,
			});
		}
		return { products, failed: false, status: response.status };
	} catch (error) {
		// Axios guarda el status en error.response.status si el server respondió con error
		const { response, message } = error as AxiosError;
		const status = response ? response.status : null;
		console.error(`[${status ?? "Network/Timeout"}] failed extracting ${url}: ${message}`);
		return { products: [], failed: true, status };
	}
}
