import type { IncomingMessage } from "http";
const MAX_BODY_BYTES = 16 * 1024 * 1024;
export class HttpBodyError extends Error {
    constructor(message: string, public readonly status: 400 | 413) {
        super(message);
        this.name = "HttpBodyError";
    }
}
export function readBody(req: IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        let bytes = 0;
        let settled = false;
        const fail = (error: Error): void => {
            if (settled) return;
            settled = true;
            chunks.length = 0;
            reject(error);
        };
        req.on("data", (chunk: Buffer | string) => {
            if (settled) return;
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            bytes += buffer.length;
            if (bytes > MAX_BODY_BYTES) {
                fail(new HttpBodyError("Request body exceeds the 16 MiB limit.", 413));
                return;
            }
            chunks.push(buffer);
        });
        req.on("end", () => {
            if (settled) return;
            settled = true;
            resolve(Buffer.concat(chunks).toString("utf8"));
        });
        req.on("aborted", () => fail(new HttpBodyError("Request body was interrupted.", 400)));
        req.on("error", (error) => fail(error));
    });
}
export async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
    const raw = await readBody(req);
    try {
        return raw ? (JSON.parse(raw) as T) : ({} as T);
    } catch {
        throw new HttpBodyError("Invalid JSON request body.", 400);
    }
}
