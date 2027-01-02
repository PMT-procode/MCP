import type { IncomingMessage } from "http";
export declare class HttpBodyError extends Error {
    readonly status: 400 | 413;
    constructor(message: string, status: 400 | 413);
}
export declare function readBody(req: IncomingMessage): Promise<string>;
export declare function readJsonBody<T>(req: IncomingMessage): Promise<T>;
