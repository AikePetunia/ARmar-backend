import sharp from "sharp";
import {
	S3Client,
	PutObjectCommand,
	HeadObjectCommand,
	type S3ServiceException,
} from "@aws-sdk/client-s3";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import type { Database } from "../../../types/database.ts";
dotenv.config();

/**
 * Consulta la DB si el producto tiene una imagen
 * Si tiene imagen, extrae el URL de la imagen, storebaseurl, y el listing id
 * lo pasa por sharp para pasarlo a 512x512 .avif
 * lo sube a cloudflare
 */
const supabase = createClient<Database>(
	process.env.SUPABASE_URL!,
	process.env.SUPABASE_SECRET_KEY!
);
const r2Client = new S3Client({
	region: "auto",
	endpoint: `https://${process.env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
	forcePathStyle: true,
	credentials: {
		accessKeyId: process.env.CLOUDFLARE_S3_ID!,
		secretAccessKey: process.env.CLOUDFLARE_S3_SECRET!,
	},
});

const PAGE_SIZE = 1000;
let imagesToUpload: {
	has_image: boolean;
	store_base_url: string;
	image_url: string | null;
	listing_id: string;
}[] = [];
const BUCKET_NAME = "imgs";
const BUCKET_PREFIX = "products";

async function getImagesFromDB() {
	let count = 0;
	while (true) { 
		const { data: products, error } = await supabase
			.from("products")
			.select(
				`
				listing_id,
				has_image, 
				image_url,
				stores!fk_store!inner (
					store_url
				)
			`
			)
			.eq("has_image", true) // la tienda tiene una URL de imagen
			.not("image_in_r2", "is", true) // y todavía no está subida
			.order("listing_id") // sin no hay orden, paginar puede repetir o saltear filas
			.range(count, count + PAGE_SIZE - 1);

		if (error) {
			console.error("erro en la DB", error);
		}

		if (!products || products.length === 0) break;

		console.log("insertando imagenes a subir...");
		products.forEach((product) => {
			const storeUrl = product.stores?.store_url || "";

			imagesToUpload.push({
				has_image: product.has_image,
				store_base_url: storeUrl,
				image_url: product.image_url,
				listing_id: product.listing_id,
			});
		});

		if (products.length < PAGE_SIZE) break;
		count += PAGE_SIZE;
	}
}

/*
has_image:   la tienda tiene una URL de imagen (lo escribe el scraper, acá no se toca)
image_in_r2: la imagen ya está subida a Cloudflare (solo lo escribe este archivo)
*/

async function markImageInR2(listing_id: string) {
	const { error } = await supabase
		.from("products")
		.update({ image_in_r2: true })
		.eq("listing_id", listing_id);

	if (error) {
		console.error("error con la DB", error);
	} else {
		console.log("DB updated con", listing_id);
	}
}

export async function convertImage() {
	await getImagesFromDB();
	console.log(`imagenes a procesar: ${imagesToUpload.length}`);

	for (let { store_base_url, image_url, listing_id } of imagesToUpload) {
		let fileName = `${listing_id}.avif`;
		let imageExistsInCloudflare;

		try {
			imageExistsInCloudflare = await doesImageExist(listing_id);
		} catch (e) {
			console.log("error en r2", e);
			continue;
		}
		 

		if (imageExistsInCloudflare) {
			console.log(`imagen ${listing_id} ya existe en r2`);
			await markImageInR2(listing_id);
			continue;
		}

		// placeholder de carga diferida: no es la foto del producto
		if (!image_url || image_url.startsWith("data:")) continue;

		try {
			// resuelve relativas ("/img/a.jpg"), "//cdn..." y absolutas
			image_url = new URL(image_url, store_base_url).href;

			const response = await fetch(image_url);
			if (!response.ok) {
				throw new Error(`error al descargar imagen${response.status}`);
			}

			let arrayBuffer = await response.arrayBuffer();
			let buffer = Buffer.from(arrayBuffer);

			let image = await sharp(buffer)
				.resize(512, 512, {
					fit: "cover",
					position: "center",
				})
				.avif({ quality: 80 })
				.toBuffer();

			const upload_success = await uploadImage(image, fileName);

			if (upload_success) await markImageInR2(listing_id);
		} catch (error) {
			// no se marca nada: se reintenta en la próxima corrida
			console.error(`fallo al procesar el listing_id ${listing_id}:`, (error as Error).message);
		}
	}
}
await convertImage();

// recibe el buffer (o sea, imagen en la memoria ram) y la sube a r2.
async function uploadImage(image: Buffer, fileName: string) {
	try {
		const uploadParams = {
			Bucket: BUCKET_NAME,
			Key: `${BUCKET_PREFIX}/${fileName}`,
			Body: image,
			ContentType: "image/avif",
		};

		//	console.log(`Uploading ${fileName} to R2...`);
		const command = new PutObjectCommand(uploadParams);
		await r2Client.send(command);

		//console.log(`Uploaded, saved as: ${fileName}`);
		return true;
	} catch (e) {
		console.log("error cloudfare", e);
		return false;
	}
}

async function doesImageExist(listing_id: string) {
	const fullKey = `${BUCKET_PREFIX}/${listing_id}.avif`; // en r2 para buscar algo, tenes que dar nombres exactos. no tiene contains
	try {
		const command = new HeadObjectCommand({
			Bucket: BUCKET_NAME,
			Key: fullKey,
		});

		await r2Client.send(command);
		return true;
	} catch (error) {
		const { name, $metadata } = error as S3ServiceException;
		if (name === "NotFound" || $metadata?.httpStatusCode === 404) {
			return false;
		}

		console.error("Error checkeando existencia de imagen en r2:", error);
		throw error;
	}
}
