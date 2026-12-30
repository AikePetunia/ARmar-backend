// scraper/config no se sube a este repo (ver .gitignore). Si el archivo existe, TypeScript usa el real
declare module "*/config/storesInformation.ts" {
	export const storesInformation: Record<string, import("./scraper.ts").StoreConfig>;
}
