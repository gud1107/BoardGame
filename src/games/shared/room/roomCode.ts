/**
 * Invite codes for every online room. Six digits from the crypto RNG: a room's
 * Realtime channel is open to anyone who knows its code, so the code is what
 * keeps strangers out (four digits were only 9,000 guesses).
 */
export const ROOM_CODE_LENGTH = 6;

export function generateRoomCode(): string {
  const span = 900_000;
  const buf = new Uint32Array(1);
  const limit = Math.floor(2 ** 32 / span) * span;
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return String(100_000 + (buf[0] % span));
}

export function isRoomCode(code: string): boolean {
  return /^\d{6}$/.test(code);
}

/** Keeps only the digits of what was typed or pasted, up to a full code. */
export function cleanRoomCodeInput(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, ROOM_CODE_LENGTH);
}
