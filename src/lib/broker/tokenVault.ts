/**
 * Browser-Encrypted Token Vault (Web Crypto PBKDF2 + AES-GCM 256-bit).
 * - Never sends passphrases or raw tokens to any server storage.
 * - Supports Session-Only Memory Mode (zero persistence) or Passphrase-Encrypted localStorage.
 */

export interface RobinhoodTokenBundle {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number; // epoch ms
  clientId?: string;
  tokenEndpoint?: string;
  authorizationEndpoint?: string;
  registrationEndpoint?: string;
  scope?: string;
  savedAt: string;
}

export interface EncryptedVaultEnvelope {
  v: 1;
  alg: "AES-GCM";
  kdf: "PBKDF2-SHA256";
  iterations: number;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
}

const VAULT_STORAGE_KEY = "invest-advisor_rh_vault_v1";
const PBKDF2_ITERATIONS = 120_000;

let memoryBundle: RobinhoodTokenBundle | null = null;

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await globalThis.crypto.subtle.importKey(
    "raw",
    enc.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return globalThis.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptVaultPayload(
  bundle: RobinhoodTokenBundle,
  passphrase: string
): Promise<EncryptedVaultEnvelope> {
  if (!passphrase || passphrase.length < 6) {
    throw new Error("Vault passphrase must be at least 6 characters.");
  }
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(bundle));
  const cipherBuf = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plaintext
  );
  return {
    v: 1,
    alg: "AES-GCM",
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_ITERATIONS,
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    ciphertextB64: toBase64(new Uint8Array(cipherBuf)),
  };
}

export async function decryptVaultPayload(
  envelope: EncryptedVaultEnvelope,
  passphrase: string
): Promise<RobinhoodTokenBundle> {
  const salt = fromBase64(envelope.saltB64);
  const iv = fromBase64(envelope.ivB64);
  const ciphertext = fromBase64(envelope.ciphertextB64);
  const key = await deriveAesKey(passphrase, salt);
  try {
    const plainBuf = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    return JSON.parse(new TextDecoder().decode(plainBuf)) as RobinhoodTokenBundle;
  } catch {
    throw new Error("Invalid vault passphrase or corrupted token vault.");
  }
}

export function setSessionTokenBundle(bundle: RobinhoodTokenBundle | null): void {
  memoryBundle = bundle;
}

export function getSessionTokenBundle(): RobinhoodTokenBundle | null {
  return memoryBundle;
}

export function hasPersistedEncryptedVault(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.localStorage.getItem(VAULT_STORAGE_KEY));
}

export async function saveEncryptedVault(
  bundle: RobinhoodTokenBundle,
  passphrase: string
): Promise<void> {
  const env = await encryptVaultPayload(bundle, passphrase);
  memoryBundle = bundle;
  if (typeof window !== "undefined") {
    window.localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(env));
  }
}

export async function unlockEncryptedVault(passphrase: string): Promise<RobinhoodTokenBundle> {
  if (typeof window === "undefined") {
    throw new Error("Browser storage unavailable.");
  }
  const raw = window.localStorage.getItem(VAULT_STORAGE_KEY);
  if (!raw) {
    throw new Error("No encrypted Robinhood vault found on this device.");
  }
  const env = JSON.parse(raw) as EncryptedVaultEnvelope;
  const bundle = await decryptVaultPayload(env, passphrase);
  memoryBundle = bundle;
  return bundle;
}

export function lockVaultMemory(): void {
  memoryBundle = null;
}

export function wipeTokenVault(): void {
  memoryBundle = null;
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(VAULT_STORAGE_KEY);
  }
}
