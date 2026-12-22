import crypto from 'node:crypto';

export function generateReference(prefix: string, date = new Date()): string {
  const year = date.getUTCFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${year}-${suffix}`;
}
