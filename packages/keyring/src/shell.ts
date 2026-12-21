// OS store through the platform's own command line tool. No native addon, so it
// compiles into the same static binary as the app.
//   darwin  security (add/find/delete-generic-password; writes via `security -i`
//           so the secret is on stdin, not argv)
//   linux   secret-tool (libsecret, Secret Service over D-Bus)
//   win32   PowerShell + advapi32 CredRead/CredWrite/CredDelete (untested here)

import { spawnSync } from "node:child_process";
import { KeyringBackend, checkName, decodeSecret, encodeSecret } from "./backend.ts";

const WIN_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Cred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public uint Flags; public uint Type; public string TargetName; public string Comment;
    public long LastWritten; public uint CredentialBlobSize; public IntPtr CredentialBlob;
    public uint Persist; public uint AttributeCount; public IntPtr Attributes;
    public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredRead(string t, uint type, uint flags, out IntPtr p);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredWrite(ref CREDENTIAL c, uint flags);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredDelete(string t, uint type, uint flags);
  [DllImport("advapi32.dll")] static extern void CredFree(IntPtr p);
  public static int Read(string target) {
    IntPtr p;
    if (!CredRead(target, 1, 0, out p)) return 2;
    var c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
    var s = Marshal.PtrToStringUni(c.CredentialBlob, (int)c.CredentialBlobSize / 2);
    CredFree(p);
    Console.Out.Write(s);
    return 0;
  }
  public static int Write(string target, string user, string secret) {
    var blob = Encoding.Unicode.GetBytes(secret);
    var h = Marshal.AllocHGlobal(blob.Length);
    Marshal.Copy(blob, 0, h, blob.Length);
    var c = new CREDENTIAL();
    c.Type = 1; c.TargetName = target; c.UserName = user; c.Persist = 2;
    c.CredentialBlobSize = (uint)blob.Length; c.CredentialBlob = h;
    var ok = CredWrite(ref c, 0);
    Marshal.FreeHGlobal(h);
    return ok ? 0 : 1;
  }
  public static int Delete(string target) { return CredDelete(target, 1, 0) ? 0 : 2; }
}
'@
$op = $env:KR_OP; $t = $env:KR_TARGET; $u = $env:KR_USER
if ($op -eq 'get') { exit [Cred]::Read($t) }
if ($op -eq 'set') { $s = [Console]::In.ReadToEnd(); exit [Cred]::Write($t, $u, $s) }
if ($op -eq 'delete') { exit [Cred]::Delete($t) }
exit 1
`;

function platform(): string {
  return String(process.platform);
}

function run(cmd: string, args: string[], input: string | null, env: string[]): [number, string] {
  const r = spawnSync(cmd, args, {
    encoding: "utf8",
    input: input === null ? "" : input,
    env: shellEnv(env),
  });
  if (r.error) {
    throw new Error("keyring:unavailable: cannot run " + cmd);
  }
  return [r.status === null ? -1 : r.status, String(r.stdout)];
}

// Inherit the environment, plus KEY=VALUE pairs (used by the Windows script).
function shellEnv(extra: string[]): { [k: string]: string } {
  const out: { [k: string]: string } = {};
  const keys = Object.keys(process.env);
  for (let i = 0; i < keys.length; i++) {
    const v = process.env[keys[i]];
    if (typeof v === "string") {
      out[keys[i]] = v;
    }
  }
  for (let i = 0; i < extra.length; i++) {
    const at = extra[i].indexOf("=");
    out[extra[i].slice(0, at)] = extra[i].slice(at + 1);
  }
  return out;
}

function onPath(tool: string): boolean {
  const finder = platform() === "win32" ? "where" : "which";
  const r = spawnSync(finder, [tool], { encoding: "utf8" });
  return !r.error && r.status === 0;
}

function trimEol(s: string): string {
  let end = s.length;
  while (end > 0 && (s.charCodeAt(end - 1) === 10 || s.charCodeAt(end - 1) === 13)) {
    end = end - 1;
  }
  return s.slice(0, end);
}

export class ShellBackend extends KeyringBackend {
  os: string;

  constructor() {
    super("shell");
    this.os = platform();
  }

  available(): boolean {
    if (this.os === "darwin") {
      return onPath("security");
    }
    if (this.os === "linux") {
      // secret-tool talks to the Secret Service over the D-Bus session bus.
      const bus = process.env["DBUS_SESSION_BUS_ADDRESS"];
      return typeof bus === "string" && bus.length > 0 && onPath("secret-tool");
    }
    if (this.os === "win32") {
      return onPath("powershell");
    }
    return false;
  }

  // PowerShell takes the script as UTF-16LE base64, so no quoting is involved.
  win(op: string, service: string, account: string, input: string | null): [number, string] {
    const enc = Buffer.from(WIN_SCRIPT, "utf16le").toString("base64");
    return run("powershell", ["-NoProfile", "-NonInteractive", "-EncodedCommand", enc], input, [
      "KR_OP=" + op,
      "KR_TARGET=" + account + "." + service,
      "KR_USER=" + account,
    ]);
  }

  get(service: string, account: string): string | null {
    checkName("service", service);
    checkName("account", account);
    if (this.os === "darwin") {
      const r = run(
        "security",
        ["find-generic-password", "-s", service, "-a", account, "-w"],
        null,
        [],
      );
      if (r[0] === 44) {
        return null;
      }
      if (r[0] !== 0) {
        throw new Error("keyring:read-failed: security exit " + String(r[0]));
      }
      return decodeSecret(trimEol(r[1]));
    }
    if (this.os === "linux") {
      const r = run("secret-tool", ["lookup", "service", service, "account", account], null, []);
      if (r[0] === 1 && r[1].length === 0) {
        return null;
      }
      if (r[0] !== 0) {
        throw new Error("keyring:read-failed: secret-tool exit " + String(r[0]));
      }
      return decodeSecret(trimEol(r[1]));
    }
    if (this.os === "win32") {
      const r = this.win("get", service, account, null);
      if (r[0] === 2) {
        return null;
      }
      if (r[0] !== 0) {
        throw new Error("keyring:read-failed: powershell exit " + String(r[0]));
      }
      return r[1];
    }
    throw new Error("keyring:unavailable: shell backend does not support " + this.os);
  }

  set(service: string, account: string, secret: string): void {
    checkName("service", service);
    checkName("account", account);
    if (this.os === "darwin") {
      // Names are checked above and the value is base64, so no escaping is needed.
      const cmd =
        'add-generic-password -U -s "' +
        service +
        '" -a "' +
        account +
        '" -w "' +
        encodeSecret(secret) +
        '"\n';
      const r = run("security", ["-i"], cmd, []);
      if (r[0] !== 0) {
        throw new Error("keyring:write-failed: security exit " + String(r[0]));
      }
      // `security -i` can exit 0 after printing an error, so read the entry back.
      if (this.get(service, account) !== secret) {
        throw new Error("keyring:write-failed: entry did not round-trip");
      }
      return;
    }
    if (this.os === "linux") {
      const r = run(
        "secret-tool",
        ["store", "--label=" + service, "service", service, "account", account],
        encodeSecret(secret),
        [],
      );
      if (r[0] !== 0) {
        throw new Error("keyring:write-failed: secret-tool exit " + String(r[0]));
      }
      return;
    }
    if (this.os === "win32") {
      const r = this.win("set", service, account, secret);
      if (r[0] !== 0) {
        throw new Error("keyring:write-failed: powershell exit " + String(r[0]));
      }
      return;
    }
    throw new Error("keyring:unavailable: shell backend does not support " + this.os);
  }

  delete(service: string, account: string): boolean {
    checkName("service", service);
    checkName("account", account);
    if (this.os === "darwin") {
      const r = run(
        "security",
        ["delete-generic-password", "-s", service, "-a", account],
        null,
        [],
      );
      if (r[0] === 44) {
        return false;
      }
      if (r[0] !== 0) {
        throw new Error("keyring:delete-failed: security exit " + String(r[0]));
      }
      return true;
    }
    if (this.os === "linux") {
      if (this.get(service, account) === null) {
        return false;
      }
      const r = run("secret-tool", ["clear", "service", service, "account", account], null, []);
      if (r[0] !== 0) {
        throw new Error("keyring:delete-failed: secret-tool exit " + String(r[0]));
      }
      return true;
    }
    if (this.os === "win32") {
      const r = this.win("delete", service, account, null);
      if (r[0] === 2) {
        return false;
      }
      if (r[0] !== 0) {
        throw new Error("keyring:delete-failed: powershell exit " + String(r[0]));
      }
      return true;
    }
    throw new Error("keyring:unavailable: shell backend does not support " + this.os);
  }
}
