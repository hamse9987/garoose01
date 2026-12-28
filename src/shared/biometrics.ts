/**
 * Real browser/device Fingerprint & Face ID authentication via the standard WebAuthn API.
 * Uses platform authenticators (Android BiometricPrompt Fingerprint/Face Unlock,
 * iOS Face ID/Touch ID, Windows Hello, macOS Touch ID) when hardware is available.
 * Never fakes biometric authentication on unsupported devices.
 */

const CREDENTIAL_STORAGE_KEY = 'garoose_biometric_cred_id';
const ENABLED_STORAGE_KEY = 'garoose_biometric_enabled';

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(length));
  crypto.getRandomValues(bytes);
  return bytes;
}

function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let str = '';
  for (let i = 0; i < bytes.length; i += 1) {
    str += String.fromCharCode(bytes[i]);
  }
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBuffer(base64url: string): ArrayBuffer {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function isPlatformBiometricAvailable(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    typeof window.PublicKeyCredential === 'undefined' ||
    typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !==
      'function'
  ) {
    return false;
  }
  try {
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function isBiometricLockEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.localStorage.getItem(ENABLED_STORAGE_KEY) === 'true' &&
    Boolean(window.localStorage.getItem(CREDENTIAL_STORAGE_KEY))
  );
}

export function clearBiometricEnrollment(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(CREDENTIAL_STORAGE_KEY);
  window.localStorage.removeItem(ENABLED_STORAGE_KEY);
}

export async function enrollBiometricLock(operatorName: string): Promise<void> {
  const available = await isPlatformBiometricAvailable();
  if (!available) {
    throw new Error(
      'This device or browser does not expose Fingerprint or Face ID hardware (WebAuthn platform authenticator unavailable).'
    );
  }

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: 'Garoose Exchange' },
      user: {
        id: randomBytes(16),
        name: operatorName || 'operator@garoose',
        displayName: operatorName || 'Garoose Operator',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('Biometric registration was cancelled.');
  }

  const credId = bufferToBase64Url(credential.rawId);
  window.localStorage.setItem(CREDENTIAL_STORAGE_KEY, credId);
  window.localStorage.setItem(ENABLED_STORAGE_KEY, 'true');
}

export async function verifyBiometricLock(): Promise<boolean> {
  const credId = window.localStorage.getItem(CREDENTIAL_STORAGE_KEY);
  if (!credId) {
    throw new Error('No Fingerprint or Face ID credential is enrolled yet.');
  }

  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      allowCredentials: [
        {
          id: base64UrlToBuffer(credId),
          type: 'public-key',
          transports: ['internal'],
        },
      ],
      userVerification: 'required',
      timeout: 60000,
    },
  });

  return Boolean(assertion);
}
