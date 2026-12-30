// Tablas y funciones de Supabase. Si cambia la DB, hay que actualizarlo aca.
import type { SupabaseClient } from "@supabase/supabase-js";

// { tipo: { ram: 420 }, gen: { ddr5: 180 } }
export type Facets = Record<string, Record<string, number>>;

type StoreRow = {
	store_id: string;
	store_name: string;
	store_url: string | null;
	trust_factor: number | null;
	tags: string[] | null;
	created_at: string | null;
	store_role: string[] | null;
};

type ProductRow = {
	listing_id: string;
	store_id: string;
	source_page_url: string | null;
	product_url: string | null;
	title_raw: string | null;
	image_url: string | null;
	stock_status: boolean;
	product_tags: string[] | null;
	last_price: number | null;
	last_scraped_at: string | null;
	missing: number;
	last_run_id: number;
	has_image: boolean;
	image_in_r2: boolean;
};

type PriceHistoryRow = {
	id: number;
	listing_id: string;
	price_value: number | null;
	currency: string | null;
	scraped_at: string | null;
};

type StoreInsert = Partial<StoreRow> & Pick<StoreRow, "store_id" | "store_name">;
type ProductInsert = Partial<ProductRow> &
	Pick<ProductRow, "listing_id" | "store_id" | "missing" | "last_run_id">;
type PriceHistoryInsert = Partial<PriceHistoryRow> & Pick<PriceHistoryRow, "listing_id">;

export type Database = {
	public: {
		Tables: {
			stores: {
				Row: StoreRow;
				Insert: StoreInsert;
				Update: Partial<StoreRow>;
				Relationships: [];
			};
			products: {
				Row: ProductRow;
				Insert: ProductInsert;
				Update: Partial<ProductRow>;
				Relationships: [
					{
						foreignKeyName: "fk_store";
						columns: ["store_id"];
						isOneToOne: false;
						referencedRelation: "stores";
						referencedColumns: ["store_id"];
					},
				];
			};
			price_history: {
				Row: PriceHistoryRow;
				Insert: PriceHistoryInsert;
				Update: Partial<PriceHistoryRow>;
				Relationships: [];
			};
		};
		Views: Record<never, never>;
		Functions: {
			product_facets: {
				Args: {
					p_tokens?: string[];
					p_capacities?: string[];
					p_type?: string | null;
					p_type_titles?: string[];
					p_tags?: string[];
					p_roles?: string[];
					p_province_tags?: string[];
					p_store_id?: string | null;
					p_min_price?: number | null;
					p_max_price?: number | null;
					p_max_missing?: number;
					p_since?: string;
				};
				Returns: Facets;
			};
			increment_missingv2: {
				Args: { p_store_id: string; p_current_run_id: number };
				Returns: undefined;
			};
			purge_product: {
				Args: { p_days_old?: number; p_mising_min?: number };
				Returns: number;
			};
		};
		Enums: Record<never, never>;
		CompositeTypes: Record<never, never>;
	};
};

export type Store = StoreRow;
export type Product = ProductRow;
export type NewStore = StoreInsert;
export type NewProduct = ProductInsert;
export type Db = SupabaseClient<Database>;
