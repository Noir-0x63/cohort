const PBKDF2_ITERATIONS = 210_000;
const ECDH_ALGO: EcKeyGenParams = { name: "ECDH", namedCurve: "P-256" };

export interface RecoveryBundle {
  version: 1;
  salt: number[];
  iv: number[];
  encryptedPkcs8: number[];
  publicKeyJwk: string;
}

async function deriveBackupKey(
  passphrase: string,
  salt: Uint8Array,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    usage
  );
}

/**
 * Cifra un par de llaves generado temporalmente como extractable durante el registro
 * y devuelve el bundle de respaldo + un CryptoKeyPair no extraíble para guardar en IndexedDB.
 */
export async function createProtectedBackupAndNonExtractablePair(
  extractablePair: CryptoKeyPair,
  publicKeyJwk: string,
  passphrase: string
): Promise<{ bundle: RecoveryBundle; nonExtractablePair: CryptoKeyPair }> {
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", extractablePair.privateKey);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveBackupKey(passphrase, salt, ["encrypt"]);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aesKey, pkcs8);

  const nonExtractablePrivate = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8,
    ECDH_ALGO,
    false, // extractable: false en IndexedDB
    ["deriveKey"]
  );

  return {
    bundle: {
      version: 1,
      salt: Array.from(salt),
      iv: Array.from(iv),
      encryptedPkcs8: Array.from(new Uint8Array(encrypted)),
      publicKeyJwk,
    },
    nonExtractablePair: {
      privateKey: nonExtractablePrivate,
      publicKey: extractablePair.publicKey,
    },
  };
}

/**
 * Importa un respaldo .studykey en un nuevo dispositivo protegiendo la llave privada
 * con extractable: false al guardarla en IndexedDB.
 */
export async function importRecoveryBundle(
  bundleJson: string,
  passphrase: string
): Promise<{ privateKey: CryptoKey; publicKey: CryptoKey; publicKeyJwk: string }> {
  const bundle = JSON.parse(bundleJson) as RecoveryBundle;
  if (bundle.version !== 1) {
    throw new Error("Versión de respaldo no soportada.");
  }

  const aesKey = await deriveBackupKey(passphrase, new Uint8Array(bundle.salt), ["decrypt"]);
  const pkcs8 = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(bundle.iv) },
    aesKey,
    new Uint8Array(bundle.encryptedPkcs8)
  );

  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8,
    ECDH_ALGO,
    false, // extractable: false
    ["deriveKey"]
  );

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    JSON.parse(bundle.publicKeyJwk),
    ECDH_ALGO,
    true,
    []
  );

  return {
    privateKey,
    publicKey,
    publicKeyJwk: bundle.publicKeyJwk,
  };
}
