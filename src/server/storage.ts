import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Config } from "./config.ts";

export interface StoredObject {
  sizeBytes: number;
  contentType: string | null;
  sha256: string | null;
}

export interface UploadTarget {
  url: string;
  headers: Record<string, string>;
}

export interface Storage {
  createUploadTarget(input: {
    key: string;
    contentType: string;
    sizeBytes: number;
    sha256Hex: string;
    expiresIn: number;
  }): Promise<UploadTarget>;
  head(key: string): Promise<StoredObject | null>;
  readPrefix(key: string, bytes: number): Promise<Uint8Array>;
  readChunks(key: string): AsyncIterable<Uint8Array>;
  createDownloadUrl(input: {
    key: string;
    filename: string;
    contentType: string;
    expiresIn: number;
  }): Promise<string>;
  delete(key: string): Promise<void>;
}

export function storagePublicOrigin(
  config: Pick<Config, "AWS_ENDPOINT_URL" | "AWS_S3_BUCKET_NAME" | "AWS_S3_URL_STYLE">,
): string {
  const endpoint = new URL(config.AWS_ENDPOINT_URL);
  if (config.AWS_S3_URL_STYLE === "virtual") {
    endpoint.hostname = `${config.AWS_S3_BUCKET_NAME}.${endpoint.hostname}`;
  }
  return endpoint.origin;
}

function hexToBase64(hex: string): string {
  return Buffer.from(hex, "hex").toString("base64");
}

function inlineDisposition(filename: string): string {
  const fallback = filename.replace(/[^\w. -]/g, "_").replace(/[\r\n"]/g, "_");
  return `inline; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export class S3Storage implements Storage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: Config) {
    this.bucket = config.AWS_S3_BUCKET_NAME;
    this.client = new S3Client({
      region: config.AWS_DEFAULT_REGION,
      endpoint: config.AWS_ENDPOINT_URL,
      forcePathStyle: config.AWS_S3_URL_STYLE === "path",
      credentials: {
        accessKeyId: config.AWS_ACCESS_KEY_ID,
        secretAccessKey: config.AWS_SECRET_ACCESS_KEY,
      },
    });
  }

  async createUploadTarget(input: {
    key: string;
    contentType: string;
    sizeBytes: number;
    sha256Hex: string;
    expiresIn: number;
  }): Promise<UploadTarget> {
    const checksum = hexToBase64(input.sha256Hex);
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: input.key,
      ContentType: input.contentType,
      ContentLength: input.sizeBytes,
      ChecksumSHA256: checksum,
      Metadata: { sha256: input.sha256Hex },
    });
    return {
      url: await getSignedUrl(this.client, command, { expiresIn: input.expiresIn }),
      headers: {
        "content-type": input.contentType,
        "x-amz-checksum-sha256": checksum,
        "x-amz-meta-sha256": input.sha256Hex,
      },
    };
  }

  async head(key: string): Promise<StoredObject | null> {
    try {
      const response = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return {
        sizeBytes: response.ContentLength ?? 0,
        contentType: response.ContentType ?? null,
        sha256:
          response.Metadata?.sha256 ??
          (response.ChecksumSHA256
            ? Buffer.from(response.ChecksumSHA256, "base64").toString("hex")
            : null),
      };
    } catch (error) {
      if (error instanceof Error && (error.name === "NotFound" || error.name === "NoSuchKey"))
        return null;
      throw error;
    }
  }

  async readPrefix(key: string, bytes: number): Promise<Uint8Array> {
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Range: `bytes=0-${Math.max(0, bytes - 1)}`,
      }),
    );
    if (!response.Body) return new Uint8Array();
    return response.Body.transformToByteArray();
  }

  async *readChunks(key: string): AsyncIterable<Uint8Array> {
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    if (!response.Body) return;
    const body = response.Body as AsyncIterable<Uint8Array>;
    for await (const chunk of body) {
      yield chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    }
  }

  async createDownloadUrl(input: {
    key: string;
    filename: string;
    contentType: string;
    expiresIn: number;
  }): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: input.key,
        ResponseContentType: input.contentType,
        ResponseContentDisposition: inlineDisposition(input.filename),
      }),
      { expiresIn: input.expiresIn },
    );
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
