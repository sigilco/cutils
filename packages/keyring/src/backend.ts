// The keyring port. Backends subclass KeyringBackend; the base class is the
// contract and throws, so a half-written backend fails loudly. A class
// hierarchy (not a union of classes) keeps this inside the scriptc subset.

export const ENCODED_PREFIX = "b64:";

// Names reach a child process or an OS API, so the accepted set is closed:
// 1..128 printable ASCII characters, no quotes, no backslash.
export function checkName(label: string, v: string): void {
  if (v.length < 1 || v.length > 128) {
    throw new Error("keyring:invalid-" + label + ": length must be 1..128");
  }
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c < 32 || c > 126 || c === 34 || c === 39 || c === 92 || c === 96) {
      throw new Error("keyring:invalid-" + label + ": unsupported character at " + String(i));
    }
  }
}

export function encodeSecret(secret: string): string {
  return ENCODED_PREFIX + Buffer.from(secret, "utf8").toString("base64");
}

// Entries written by other tools have no prefix and are returned as stored.
export function decodeSecret(stored: string): string {
  if (stored.indexOf(ENCODED_PREFIX) === 0) {
    return Buffer.from(stored.slice(ENCODED_PREFIX.length), "base64").toString("utf8");
  }
  return stored;
}

export class KeyringBackend {
  name: string;

  constructor(name: string) {
    this.name = name;
  }

  // True when this backend can serve the current host.
  available(): boolean {
    return false;
  }

  // The secret, or null when no entry exists.
  get(_service: string, _account: string): string | null {
    throw new Error("keyring:not-implemented: " + this.name + ".get");
  }

  set(_service: string, _account: string, _secret: string): void {
    throw new Error("keyring:not-implemented: " + this.name + ".set");
  }

  // True when an entry was removed, false when there was none.
  delete(_service: string, _account: string): boolean {
    throw new Error("keyring:not-implemented: " + this.name + ".delete");
  }
}
