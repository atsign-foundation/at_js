/** The file name of the bridge manifest, in a release and in `.bridge/`. */
export const BRIDGE_MANIFEST: string;

export function parseBridgeRef(text: string): { tag: string; sha256: string; manifestSha256: string };
export function sha256Hex(bytes: Uint8Array): string;
export function resolveBundleSource(options: {
  root: string;
  env: Record<string, string | undefined>;
  exists: (path: string) => boolean;
}): string;
export function stripSourceMapComment(text: string): string;
export function publishGuard(options: {
  root: string;
  env: Record<string, string | undefined>;
  exists: (path: string) => boolean;
}): void;
export function verifyDist(options: {
  root: string;
  env: Record<string, string | undefined>;
  exists: (path: string) => boolean;
}): void;
