// Arma la URL final de una categoría a partir de store_url + path, sin importar cómo estén escritos
// (barras de más o de menos, espacios, o un path que ya es una URL completa).
export function joinUrl(base: string, path = "") {
	const cleanBase = base.trim();
	const cleanPath = path.trim();
	// bases tipo "https://tienda.com/productos?" reciben parámetros, no segmentos
	if (cleanBase.endsWith("?") && !/^https?:\/\//i.test(cleanPath)) return cleanBase + cleanPath;

	// la barra final de la base hace que el path se agregue y no reemplace el último segmento
	const root = new URL(cleanBase.replace(/\/*$/, "/"));
	const relative = cleanPath.startsWith("?") ? cleanPath : cleanPath.replace(/^\/+/, "");
	const url = new URL(relative, root);
	url.pathname = url.pathname.replace(/\/{2,}/g, "/");
	return url.href;
}

// Atributos donde puede estar la foto, en orden: primero los de carga diferida, "src" al final.
export const IMAGE_ATTRIBUTES = ["data-src", "data-lazy-src", "data-srcset", "srcset", "src"];
const PLACEHOLDER = /^data:|empty-placeholder|img-no-disponible|no-photo/i;

// values: los valores de IMAGE_ATTRIBUTES de una <img>, en el mismo orden. Devuelve "" si no hay foto real.
export function pickImageUrl(values: (string | null | undefined)[]) {
	for (const [i, value] of values.entries()) {
		let url = value?.trim();
		// srcset es "url 300w, url 600w": la última suele ser la más grande
		if (url && IMAGE_ATTRIBUTES[i].endsWith("srcset")) url = url.split(/,\s+/).pop()!.split(/\s+/)[0];
		if (url && !PLACEHOLDER.test(url)) return url;
	}
	return "";
}

export function parsePrice(priceStr: string | undefined) {
	if (!priceStr) return null;
	const raw = priceStr;
	const value = parseInt(priceStr.replace(/\$/g, "").replace(/\./g, "").replace(/,/g, "."), 10);
	return value;
}

export function hashCode(str: string) {
	let hash = 0;
	for (const char of str) {
		hash = (hash << 5) - hash + char.charCodeAt(0);
		hash |= 0;
	}
	return Math.abs(hash).toString(16).padStart(8, "0");
}

export function getFirstValue(obj: any, paths: string | string[] | undefined): any {
	if (!paths) return undefined;
	if (Array.isArray(paths)) {
		return paths.map((path) => getValueByPath(obj, path)).find((value) => value !== undefined);
	}
	return getValueByPath(obj, paths);
}

export function getValueByPath(obj: any, path: string | undefined): any {
	if (!obj || !path) return undefined;
	const parts = path
		.replace(/\?\./g, ".")
		.replace(/\[(\d+)\]/g, ".$1")
		.split(".");

	return parts.reduce((current, key) => {
		if (current === undefined || current === null) return undefined;
		return current[key];
	}, obj);
}
