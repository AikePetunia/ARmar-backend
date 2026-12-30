import { chromium, type Browser, type Page } from "playwright";
import { hashCode, parsePrice, joinUrl, pickImageUrl, IMAGE_ATTRIBUTES } from "./utils/utils.ts";
import type { ScrapedProduct, StoreConfig } from "../../types/scraper.ts";
// import { convertImage } from "./utils/convertAndUploadImage.ts";

export class PlaywrightScraping {
	rawHref: boolean; // true = guardar el href tal cual (igual que cheerio, así listing_id no cambia)
	failedPages: string[] = [];
	config: StoreConfig;
	runId: number;
	seen: Set<string>;
	store_base_url: string;
	browser?: Browser;

	constructor(
		config: StoreConfig,
		runId = Date.now(),
		seen = new Set<string>(),
		store_base_url: string,
		{ rawHref = false } = {}
	) {
		this.rawHref = rawHref;
		this.config = config;
		this.runId = runId;
		this.seen = seen;
		this.store_base_url = store_base_url;
	}

	async initialize() {
		this.browser = await chromium.launch({ headless: true });
		return this.browser.newPage();
	}

	async scrapeProducts() {
		let allProducts: ScrapedProduct[] = [];
		const storeId = this.config.store_id;

		try {
			const tab = await this.initialize();

			for (const page of this.config.pages) {
				const categoryUrl = this.buildUrl(page);
				console.log("[Playwright] Extrañendo productos desde:", categoryUrl);
				try {
					try {
						await tab.goto(categoryUrl, { waitUntil: "networkidle", timeout: 30000 });
					} catch {
						await tab.goto(categoryUrl, { waitUntil: "domcontentloaded" });
						await tab.waitForTimeout(2000);
					}

					const products = await this.extractProductsFromPage(tab, categoryUrl, storeId);
					if (!products || products.length === 0) {
						this.failedPages.push(page);
						continue;
					}

					allProducts = allProducts.concat(products);
				} catch (error) {
					console.error(`Error in ${this.config.store_name}:`, error);
					this.failedPages.push(page); // una página rota no corta las demás
				}
			}
		} finally {
			await this.browser?.close();
		}

		return allProducts;
	}

	async extractProductsFromPage(tab: Page, categoryUrl: string, storeId: string) {
		const { selectors } = this.config;
		const rawProducts = await tab.$$eval(
			selectors.productWrapper,
			(products, { sel, rawHref, imageAttributes }) => {
				return products
					.map((product) => {
						const title_raw = product.querySelector<HTMLElement>(sel.title_raw)?.innerText?.trim();
						const link = product.querySelector<HTMLAnchorElement>(sel.product_url);
						const productUrl = rawHref ? link?.getAttribute("href") : link?.href;

						if (!title_raw || !productUrl) return null;

						const imgElement = product.querySelector(sel.image_url);
						const imageValues = imageAttributes.map((attr) => imgElement?.getAttribute(attr));
						const priceText = product.querySelector<HTMLElement>(sel.price)?.innerText?.trim();

						return { title_raw, productUrl, imageValues, priceText };
					})
					.filter((product) => product !== null);
			},
			{ sel: selectors, rawHref: this.rawHref, imageAttributes: IMAGE_ATTRIBUTES }
		);

		let products: ScrapedProduct[] = [];
		for (const raw of rawProducts) {
			const listing_id = `${storeId}_${hashCode(raw.productUrl)}`;

			if (this.seen.has(listing_id)) continue;
			this.seen.add(listing_id);

			// let hasImageBool = await convertImage(raw.imageUrl, this.store_base_url, listing_id);

			const imageUrl = pickImageUrl(raw.imageValues);

			products.push({
				listing_id,
				store_id: storeId,
				source_page_url: categoryUrl,
				product_url: raw.productUrl,
				title_raw: raw.title_raw,
				image_url: imageUrl,
				has_image: imageUrl !== "",
				stock_status: true,
				product_tags: [],
				last_price: parsePrice(raw.priceText),
				last_scraped_at: new Date().toISOString(),
				missing: 0,
				last_run_id: this.runId,
			});
		}
		return products;
	}

	buildUrl(category: string) {
		return joinUrl(this.config.store_url, category);
	}
}


/* No estoy viendo todos los atributos posibles en donde puede estar una imagen
debo de subir la imagen a s3:
- No repetir la imagen
- No tenerla en local
- Subir la imagen
- El servirlo ya lo tengo


Problemas colgados:
- Por una cadena de funciones async await, el fetch de products tarda.

 */