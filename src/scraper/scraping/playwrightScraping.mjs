import { chromium } from "playwright";
import { hashCode, parsePrice, joinUrl } from "./utils/utils.mjs";
// import { convertImage } from "./utils/convertAndUploadImage.mjs";

export class PlaywrightScraping {
	constructor(config, runId = Date.now(), seen = new Set(), store_base_url, { rawHref = false } = {}) {
		this.rawHref = rawHref; // true = guardar el href tal cual (igual que cheerio, así listing_id no cambia)
		this.failedPages = [];
		this.config = config;
		this.runId = runId;
		this.seen = seen;
		this.store_base_url = store_base_url;
	}

	async initialize() {
		this.browser = await chromium.launch({ headless: true });
		this.page = await this.browser.newPage();
	}

	async scrapeProducts() {
		let allProducts = [];
		const storeId = this.config.store_id;

		try {
			await this.initialize();

			for (const page of this.config.pages) {
				const categoryUrl = this.buildUrl(page);
				console.log("[Playwright] Extrañendo productos desde:", categoryUrl);
				try {
					try {
						await this.page.goto(categoryUrl, { waitUntil: "networkidle", timeout: 30000 });
					} catch {
						await this.page.goto(categoryUrl, { waitUntil: "domcontentloaded" });
						await this.page.waitForTimeout(2000);
					}

					const products = await this.extractProductsFromPage(categoryUrl, storeId);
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
			await this.browser.close();
		}

		return allProducts;
	}

	async extractProductsFromPage(categoryUrl, storeId) {
		const { selectors } = this.config;
		const rawProducts = await this.page.$$eval(
			selectors.productWrapper,
			(products, { sel, rawHref }) => {
				return products
					.map((product) => {
						const title_raw = product.querySelector(sel.title_raw)?.innerText?.trim();
						const link = product.querySelector(sel.product_url);
						const productUrl = rawHref ? link?.getAttribute("href") : link?.href;

						if (!title_raw || !productUrl) return null;

						const imgElement = product.querySelector(sel.image_url);
						const imageUrl =
							imgElement?.getAttribute("src") ||
							imgElement?.getAttribute("data-src") ||
							imgElement?.getAttribute("data-lazy-src") ||
							imgElement?.getAttribute("srcset") ||
							"";
						const priceText = product.querySelector(sel.price)?.innerText?.trim();

						return { title_raw, productUrl, imageUrl, priceText };
					})
					.filter((product) => product !== null);
			},
			{ sel: selectors, rawHref: this.rawHref }
		);

		let products = [];
		for (const raw of rawProducts) {
			const listing_id = `${storeId}_${hashCode(raw.productUrl)}`;

			if (this.seen.has(listing_id)) continue;
			this.seen.add(listing_id);

			// let hasImageBool = await convertImage(raw.imageUrl, this.store_base_url, listing_id);

			products.push({
				listing_id,
				store_id: storeId,
				source_page_url: categoryUrl,
				product_url: raw.productUrl,
				title_raw: raw.title_raw,
				image_url: raw.imageUrl,
				has_image: raw.imageUrl.trim() !== "",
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

	buildUrl(category) {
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