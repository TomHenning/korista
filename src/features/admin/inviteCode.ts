export const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateInviteCode(length = 8): string {
  const alphabet = INVITE_CODE_ALPHABET;
  const alphabetLength = alphabet.length;
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);
  let result = '';
  for (let i = 0; i < length; i++) {
    result += alphabet[values[i] % alphabetLength];
  }
  return result;
}
