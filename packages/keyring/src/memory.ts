// Process-lifetime store for tests and hosts with no OS store. Parallel arrays
// instead of a Map keep the field types concrete.

import { KeyringBackend, checkName } from "./backend.ts";

export class MemoryBackend extends KeyringBackend {
  keys: string[];
  values: string[];

  constructor() {
    super("memory");
    this.keys = [];
    this.values = [];
  }

  available(): boolean {
    return true;
  }

  indexOf(service: string, account: string): number {
    checkName("service", service);
    checkName("account", account);
    const k = service + "\u0000" + account;
    for (let i = 0; i < this.keys.length; i++) {
      if (this.keys[i] === k) {
        return i;
      }
    }
    return -1;
  }

  get(service: string, account: string): string | null {
    const i = this.indexOf(service, account);
    return i < 0 ? null : this.values[i];
  }

  set(service: string, account: string, secret: string): void {
    const i = this.indexOf(service, account);
    if (i < 0) {
      this.keys.push(service + "\u0000" + account);
      this.values.push(secret);
    } else {
      this.values[i] = secret;
    }
  }

  delete(service: string, account: string): boolean {
    const i = this.indexOf(service, account);
    if (i < 0) {
      return false;
    }
    this.keys.splice(i, 1);
    this.values.splice(i, 1);
    return true;
  }
}
