export interface OfflineUser {
  id: string;
  email: string;
  username: string;
  fullName: string;
  businessName: string;
  location: string;
  currentWeek: string;
  photoUrl: string;
  motto?: string;
  operationPeriodMode?: 'weeks' | 'months';
  revenueTarget?: number;
  role?: 'admin' | 'agent';
  adminId?: string;
}

interface OfflineCredential {
  salt: string;
  verifier: string;
  iterations: number;
  user: OfflineUser;
}

const STORAGE_KEY = 'upshop_offline_credentials_v1';
const PBKDF2_ITERATIONS = 600_000;

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(value: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function isOfflineUser(value: unknown): value is OfflineUser {
  if (!value || typeof value !== 'object') return false;
  const user = value as Record<string, unknown>;
  return (
    typeof user.id === 'string' &&
    typeof user.email === 'string' &&
    typeof user.username === 'string' &&
    typeof user.fullName === 'string' &&
    typeof user.businessName === 'string' &&
    typeof user.location === 'string' &&
    typeof user.currentWeek === 'string' &&
    typeof user.photoUrl === 'string' &&
    (user.role === 'admin' || user.role === 'agent')
  );
}

function readCredentials(): Record<string, OfflineCredential> {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (!stored) return {};

  const parsed: unknown = JSON.parse(stored);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Saved offline sign-in data is invalid.');
  }
  return parsed as Record<string, OfflineCredential>;
}

async function deriveVerifier(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

function matchesVerifier(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

export async function cacheOfflineCredential(
  username: string,
  password: string,
  user: OfflineUser,
): Promise<void> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('This device does not support secure offline sign-in.');
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const record: OfflineCredential = {
    salt: bytesToHex(salt),
    verifier: await deriveVerifier(password, salt, PBKDF2_ITERATIONS),
    iterations: PBKDF2_ITERATIONS,
    user,
  };
  const credentials = readCredentials();
  credentials[normalizeUsername(username)] = record;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(credentials));
}

export async function verifyOfflineCredential(
  username: string,
  password: string,
): Promise<OfflineUser | null> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('This device does not support secure offline sign-in.');
  }

  const credentials = readCredentials();
  const record = credentials[normalizeUsername(username)];
  if (!record) return null;

  const salt = hexToBytes(record.salt);
  if (
    !salt ||
    typeof record.verifier !== 'string' ||
    !Number.isInteger(record.iterations) ||
    record.iterations < 1 ||
    !isOfflineUser(record.user)
  ) {
    throw new Error('Saved offline sign-in data is invalid.');
  }

  const verifier = await deriveVerifier(password, salt, record.iterations);
  return matchesVerifier(verifier, record.verifier) ? record.user : null;
}

export function removeOfflineCredential(username: string): void {
  const credentials = readCredentials();
  delete credentials[normalizeUsername(username)];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(credentials));
}

export function updateOfflineUser(username: string, user: OfflineUser): void {
  const credentials = readCredentials();
  const key = normalizeUsername(username);
  const record = credentials[key];
  if (!record) return;
  credentials[key] = { ...record, user };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(credentials));
}
