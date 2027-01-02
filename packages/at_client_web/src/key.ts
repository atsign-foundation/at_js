/** The parts of a notification's key, as the bridge parses and verifies them. */
export interface BridgeKeyParts {
  name: string;
  namespace: string | null;
  sharedWith: string | null;
  sharedBy: string;
  isPublic: boolean;
  isCached: boolean;
}
