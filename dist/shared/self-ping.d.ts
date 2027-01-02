export interface SelfPingConfig {
    enabled: boolean;
    url: string | null;
    intervalMs: number;
    reason: string | null;
}
export interface SelfPingState {
    enabled: boolean;
    running: boolean;
    intervalMs: number;
    lastAt: number | null;
    nextAt: number | null;
    latencyMs: number | null;
    lastStatus: number | null;
    successes: number;
    failures: number;
    consecutiveFailures: number;
    reason: string | null;
}
export declare function resolveSelfPingConfig(env?: NodeJS.ProcessEnv): SelfPingConfig;
export declare function createSelfPingMonitor(config: SelfPingConfig, request?: typeof fetch): {
    run: () => Promise<void>;
    snapshot: () => SelfPingState;
    start: () => void;
    stop: () => void;
};
export declare function startSelfPing(): void;
export declare function getSelfPingState(): SelfPingState;
