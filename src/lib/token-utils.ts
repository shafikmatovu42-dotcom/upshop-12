export function generateToken(userId: string, extra?: Record<string, unknown>): string {
  const payload = { userId, ...extra, exp: Date.now() + 30 * 24 * 60 * 60 * 1000 };
  return btoa(JSON.stringify(payload));
}
