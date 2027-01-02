import type { IncomingMessage, ServerResponse } from "node:http";
/** Compress once per process; revalidate rather than serving stale deployments. */
export declare function createStaticAsset(file: string, contentType: string): (req: IncomingMessage, res: ServerResponse) => void;
