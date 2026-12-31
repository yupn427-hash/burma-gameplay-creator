import { describe, it, expect } from 'vitest';
import { formatBurmeseNumberOrDate } from './voiceover-language-rules';

describe('formatBurmeseNumberOrDate', () => {
  it('converts standard date strings to Burmese digits', () => {
    expect(formatBurmeseNumberOrDate('2027-01-01')).toBe('၂၀၂၇-၀၁-၀၁');
    expect(formatBurmeseNumberOrDate('1999-12-31')).toBe('၁၉၉၉-၁၂-၃၁');
  });

  it('converts numbers to Burmese digits', () => {
    expect(formatBurmeseNumberOrDate(2027)).toBe('၂၀၂၇');
    expect(formatBurmeseNumberOrDate(1234567890)).toBe('၁၂၃၄၅၆၇၈၉၀');
  });

  it('converts Date objects to Burmese formatted date strings', () => {
    const date = new Date(2027, 0, 5); // January 5, 2027
    expect(formatBurmeseNumberOrDate(date)).toBe('၂၀၂၇-၀၁-၀၅');
  });

  it('handles arbitrary strings with mixed characters and numbers', () => {
    expect(formatBurmeseNumberOrDate('Version 1.2.3')).toBe('Version ၁.၂.၃');
    expect(formatBurmeseNumberOrDate('Room 404')).toBe('Room ၄၀၄');
  });

  it('handles strings with no digits correctly', () => {
    expect(formatBurmeseNumberOrDate('hello')).toBe('hello');
  });
});
