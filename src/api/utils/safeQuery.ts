// sanitizador asi no hace boom la db

const MAX_QUERY_LENGTH = 100;
const MAX_SEARCH_TOKENS = 8;
const STORE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

// saca los caracteres que rompen PostgREST y los comodines de LIKE
export function sanitizeSearchQuery(rawQuery: unknown) {
	if (typeof rawQuery !== "string") return "";

	return rawQuery
		.slice(0, MAX_QUERY_LENGTH)
		.replace(/[%_,()\\:*"'.]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

// "rtx 4060" -> ["rtx", "4060"], para pedir que el titulo contenga todas las palabras
export function toSearchTokens(sanitizedQuery: string): string[] {
	if (!sanitizedQuery) return [];

	return sanitizedQuery.split(" ").filter(Boolean).slice(0, MAX_SEARCH_TOKENS);
}

// null = no vino el param, false = vino pero es invalido
export function sanitizeStoreId(rawStoreId: unknown): string | false | null {
	if (typeof rawStoreId !== "string" || rawStoreId.trim() === "") return null;

	const storeId = rawStoreId.trim();
	return STORE_ID_PATTERN.test(storeId) ? storeId : false;
}

export function sanitizeInteger<T extends number | null = null>(
	rawValue: unknown,
	{ min, max, fallback = null as T }: { min: number; max: number; fallback?: T }
): number | T {
	const value = Number.parseInt(String(rawValue), 10);
	if (Number.isNaN(value)) return fallback;

	return Math.min(Math.max(value, min), max);
}

/*
	Sort estilo Meilisearch: "campo:asc" / "campo:desc".
	Solo se aceptan los campos de la whitelist, el resto se ignora
*/
const SORTABLE_FIELDS: Record<string, string> = {
	last_price: "last_price",
	trust_factor: "stores(trust_factor)",
	missing: "missing",
	last_scraped_at: "last_scraped_at",
};

export function sanitizeSort(rawSort: unknown) {
	if (typeof rawSort !== "string") return null;

	const [field, direction = "asc"] = rawSort.split(":");
	const column = SORTABLE_FIELDS[field];
	if (!column) return null;

	const normalizedDirection = direction.toLowerCase();
	if (normalizedDirection !== "asc" && normalizedDirection !== "desc") return null;

	return { column, ascending: normalizedDirection === "asc" };
}

// "hogar" todavia no es un store_role en la DB: esta en stores.tags
export const HOGAR = "hogar";

// "componentes,geek" -> ["componentes", "geek"], ignora lo que no sea un store_role
const STORE_ROLES = [
	"componentes",
	"perifericos",
	"setup",
	"geek",
	"accesorios",
	"consolas",
	"oficina",
	HOGAR,
];

export function sanitizeStoreRoles(rawRoles: unknown): string[] {
	if (typeof rawRoles !== "string") return [];

	const roles = rawRoles.split(",").map((role) => role.trim().toLowerCase());
	return STORE_ROLES.filter((role) => roles.includes(role));
}

// la provincia sale de stores.tags, donde algunas tiendas solo tienen la ciudad
const EXTRA_PROVINCE_TAGS: Record<string, string[]> = {
	"buenos aires": ["mar del plata"],
	caba: ["CABA"],
	"rio negro": ["bariloche"],
	"santa fe": ["rosario"],
};

// "Córdoba" -> ["cordoba"], [] si no vino
export function toProvinceTags(rawProvince: unknown): string[] {
	if (typeof rawProvince !== "string") return [];

	const province = rawProvince
		.slice(0, 40)
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase()
		.replace(/[^a-z ]/g, "")
		.trim();
	if (!province) return [];

	return [
		province,
		...(Object.hasOwn(EXTRA_PROVINCE_TAGS, province) ? EXTRA_PROVINCE_TAGS[province] : []),
	];
}

// "tipo:ram,gen:ddr4,gen:ddr5" ->["tipo:ram", ...], ignora lo que no sea clave:valor (ver scraper/tagging)
export function sanitizeTags(rawTags: unknown): string[] {
	if (typeof rawTags !== "string") return [];

	return rawTags
		.split(",")
		.map((tag) => tag.trim().toLowerCase())
		.filter((tag) => /^[a-z_]{1,20}:[a-z0-9_.]{1,20}$/.test(tag))
		.slice(0, 20);
}

// agrupa por clave: dentro de un grupo vale cualquiera, entre grupos se cumplen todos
export function groupTags(tags: string[]) {
	const groups: Record<string, string[]> = {};
	for (const tag of tags) (groups[tag.split(":")[0]] ??= []).push(tag);
	return Object.values(groups);
}

// Distintas formas de pedir un mismo tipo de producto (ver scraper/tagging).
// titles: como lo nombra el titulo de algo que no es de ese tipo ("Soporte para Placa de Video").
// "*" es cualquier texto y "_" cualquier letra (con o sin tilde)
const TYPE_SYNONYMS: Record<string, { words: RegExp; titles: string[] }> = {
	gpu: {
		words:
			/(?<!\btabletas? )\b((tarjetas?|placas?)( de)? (gr[aá]ficas?|video)|gr[aá]ficas?|gpus?)\b/i,
		titles: ["placa*video", "tarjeta*video", "gr_fica", "gpu"],
	},
};

// "tarjeta grafica 4060" -> { text: "4060", type: "gpu" }
export function splitType(sanitizedQuery: string) {
	for (const [type, { words, titles }] of Object.entries(TYPE_SYNONYMS)) {
		if (!words.test(sanitizedQuery)) continue;

		const text = sanitizedQuery.replace(words, " ").replace(/\s+/g, " ").trim();
		// "graficas" a secas pide el producto; con mas palabras puede ser un accesorio ("soporte grafica")
		return { text, type, typeTitles: text ? titles : [] };
	}
	return { text: sanitizedQuery, type: null, typeTitles: [] };
}

// "ssd 1 tb" -> { text: "ssd", capacities: ["1tb"] }, para que "16gb" encuentre "16 GB"
export function splitCapacities(sanitizedQuery: string) {
	const capacities: string[] = [];
	const text = sanitizedQuery
		.replace(/\b(\d{1,4}) ?(gb|tb)\b/gi, (_, amount: string, unit: string) => {
			capacities.push(`${amount}${unit.toLowerCase()}`);
			return " ";
		})
		.replace(/\s+/g, " ")
		.trim();
	return { text, capacities: capacities.slice(0, 3) };
}
