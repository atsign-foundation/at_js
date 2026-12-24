export function parseBridgeRef(text: string): { tag: string; sha256: string; manifestSha256: string };
export function sha256Hex(bytes: Uint8Array): string;
export function resolveBundleSource(options: {
  root: string;
  env: Record<string, string | undefined>;
  exists: (path: string) => boolean;
}): string;
export function stripSourceMapComment(text: string): string;
