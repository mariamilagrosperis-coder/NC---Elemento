/** Almacenamiento privado de adjuntos: disco local (desarrollo / servidor propio) u objeto S3-compatible (R2, MinIO, S3). */
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { ALLOWED_UPLOAD_EXT, ALLOWED_UPLOAD_MIME } from "@/lib/constants";
import { BusinessError } from "../services/errors";

export interface Storage { put(key: string, data: Buffer, mime: string): Promise<void>; get(key: string): Promise<Buffer> }

class LocalStorage implements Storage {
  constructor(private dir: string) {}
  private resolve(key: string) {
    const p = path.resolve(this.dir, key);
    if (!p.startsWith(path.resolve(this.dir))) throw new Error("Ruta inválida");
    return p;
  }
  async put(key: string, data: Buffer) { const p = this.resolve(key); await fs.mkdir(path.dirname(p), { recursive: true }); await fs.writeFile(p, data); }
  async get(key: string) { return fs.readFile(this.resolve(key)); }
}

class S3Storage implements Storage {
  private client = new S3Client({
    region: process.env.S3_REGION || "auto", endpoint: process.env.S3_ENDPOINT || undefined, forcePathStyle: true,
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID!, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! },
  });
  private bucket = process.env.S3_BUCKET!;
  async put(key: string, data: Buffer, mime: string) { await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: data, ContentType: mime })); }
  async get(key: string) {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }
}

let instance: Storage | null = null;
export function storage(): Storage {
  instance ??= process.env.STORAGE_DRIVER === "s3" ? new S3Storage() : new LocalStorage(process.env.STORAGE_LOCAL_DIR ?? "./storage");
  return instance;
}

export function checkUpload(name: string, mime: string, size: number) {
  const max = Number(process.env.MAX_UPLOAD_MB ?? 15) * 1024 * 1024;
  const ext = path.extname(name).toLowerCase();
  if (size > max) throw new BusinessError(`El archivo «${name}» supera el máximo de ${process.env.MAX_UPLOAD_MB ?? 15} MB.`);
  if (!ALLOWED_UPLOAD_EXT.includes(ext) || (mime && !ALLOWED_UPLOAD_MIME.includes(mime) && mime !== "application/octet-stream"))
    throw new BusinessError(`Tipo de archivo no permitido: «${name}». Permitidos: ${ALLOWED_UPLOAD_EXT.join(", ")}`);
}
export function newKey(ticketId: string, name: string) {
  return `tickets/${ticketId}/${randomUUID()}${path.extname(name).toLowerCase()}`;
}
