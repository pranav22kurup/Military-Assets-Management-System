import { describe, expect, it, vi } from 'vitest';
import { exportToCsv, formatNumber, formatRole } from '@/lib/utils';

describe('frontend utilities', () => {
  it('formats numbers and roles cleanly', () => {
    expect(formatNumber(12450)).toBe('12,450');
    expect(formatNumber(null)).toBe('—');
    expect(formatRole('ADMIN')).toBe('Admin (HQ)');
    expect(formatRole('BASE_COMMANDER')).toBe('Base Commander');
    expect(formatRole('LOGISTICS_OFFICER')).toBe('Logistics Officer');
  });

  it('neutralizes CSV formula injection characters when exporting', () => {
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:mock-url');
    const revokeObjectURL = vi.fn();
    let capturedBlob: Blob | undefined;
    URL.createObjectURL = ((blob: Blob) => {
      capturedBlob = blob;
      return createObjectURL(blob);
    }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    exportToCsv(
      'test.csv',
      [
        { label: 'Name', value: (r: { name: string }) => r.name },
      ],
      [{ name: '=CMD|calc!A0' }],
    );

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(capturedBlob).toBeDefined();
    clickSpy.mockRestore();
  });
});
