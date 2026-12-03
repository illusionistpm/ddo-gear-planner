// A throwaway App key for the specs, in each encoding they need, made with
// WebCrypto (the worker's tsconfig has no Node types). GitHub downloads an
// App's key as PKCS#1, which WebCrypto can't export; it is the OCTET STRING
// inside the PKCS#8 encoding, so it's read out of that here.
const pair = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify']
) as CryptoKeyPair;
const pkcs8Der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey) as ArrayBuffer);
const spkiDer = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey) as ArrayBuffer);

export const TEST_APP_KEY_PKCS8 = pem('PRIVATE KEY', pkcs8Der);
export const TEST_APP_KEY_PKCS1 = pem('RSA PRIVATE KEY', pkcs1Of(pkcs8Der));
export const TEST_APP_PUBLIC_KEY = pem('PUBLIC KEY', spkiDer);

/** PrivateKeyInfo ::= SEQUENCE { INTEGER version, SEQUENCE algorithm, OCTET STRING privateKey } */
function pkcs1Of(der: Uint8Array): Uint8Array {
  let offset = headerLength(der, 0); // into the outer SEQUENCE
  offset += headerLength(der, offset) + contentLength(der, offset); // past the version
  offset += headerLength(der, offset) + contentLength(der, offset); // past the algorithm
  return der.slice(offset + headerLength(der, offset), offset + headerLength(der, offset) + contentLength(der, offset));
}

function headerLength(der: Uint8Array, offset: number): number {
  const first = der[offset + 1];
  return first < 0x80 ? 2 : 2 + (first & 0x7f);
}

function contentLength(der: Uint8Array, offset: number): number {
  const first = der[offset + 1];
  if (first < 0x80) {
    return first;
  }
  let length = 0;
  for (let i = 0; i < (first & 0x7f); i++) {
    length = (length << 8) | der[offset + 2 + i];
  }
  return length;
}

function pem(label: string, der: Uint8Array): string {
  const base64 = btoa(String.fromCharCode(...der));
  return `-----BEGIN ${label}-----\n${base64.match(/.{1,64}/g)!.join('\n')}\n-----END ${label}-----\n`;
}
