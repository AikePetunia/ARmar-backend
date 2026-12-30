import type { NewProduct } from "./database.ts";

export type StoreConfig = {
	store_name: string;
	store_id: string;
	store_url: string;
	strategy: "CHEERIO" | "PLAYWRIGHT" | "FETCH";
	disabled: string | null; // motivo: la tienda se saltea en el scraping
	public_fetching_url?: string;
	public_fetching_fields?: FetchingFields;
	store_image: string | null;
	trust_factor: number | null;
	store_role: string[];
	tags: string[];
	pages: string[];
	selectors: Selectors;
	pagination?: unknown;
};

export type Selectors = {
	productWrapper: string;
	title_raw: string;
	price: string;
	product_url: string;
	image_url: string;
};

// que campo del json de la tienda corresponde a cada dato
export type FetchingFields = {
	title_raw: string;
	price: string;
	id: string;
	product_url: { base_url: string; required_fields: string[] };
	image_url: { base_url: string; required_fields: string[]; image_extension?: string };
};

export type ScrapedProduct = NewProduct;
