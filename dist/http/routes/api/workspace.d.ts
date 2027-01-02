import type { IncomingMessage, ServerResponse } from "node:http";
/** Read-only operations snapshot: one small request per dashboard refresh. */
export declare function GET(req: IncomingMessage, res: ServerResponse, url: URL): void;
