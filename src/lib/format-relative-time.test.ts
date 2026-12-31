import { describe, it, expect } from 'vitest';
import { formatRelativeTime } from './format-relative-time';

describe('formatRelativeTime', () => {
  const baseTime = new Date('2023-01-01T12:00:00Z').getTime();

  describe('English locale (en)', () => {
    it('should format just now for very recent times', () => {
      const target = new Date(baseTime - 30 * 1000);
      expect(formatRelativeTime(target, 'en', baseTime)).toBe('just now');
    });

    it('should format minutes ago', () => {
      const target = new Date(baseTime - 5 * 60 * 1000);
      expect(formatRelativeTime(target, 'en', baseTime)).toBe('5 minutes ago');
    });

    it('should format hours ago', () => {
      const target = new Date(baseTime - 2 * 3600 * 1000);
      expect(formatRelativeTime(target, 'en', baseTime)).toBe('2 hours ago');
    });

    it('should format days ago', () => {
      const target = new Date(baseTime - 3 * 86400 * 1000);
      expect(formatRelativeTime(target, 'en', baseTime)).toBe('3 days ago');
    });

    it('should format future times', () => {
      const target = new Date(baseTime + 10 * 60 * 1000);
      expect(formatRelativeTime(target, 'en', baseTime)).toBe('in 10 minutes');
    });
  });

  describe('Burmese locale (my)', () => {
    it('should format just now in Burmese', () => {
      const target = new Date(baseTime - 30 * 1000);
      expect(formatRelativeTime(target, 'my', baseTime)).toBe('ယခုလေးတင်');
    });

    it('should format minutes ago in Burmese', () => {
      const target = new Date(baseTime - 5 * 60 * 1000);
      expect(formatRelativeTime(target, 'my', baseTime)).toBe('လွန်ခဲ့သော မိနစ် အနည်းငယ်က');
    });

    it('should format hours ago in Burmese', () => {
      const target = new Date(baseTime - 2 * 3600 * 1000);
      expect(formatRelativeTime(target, 'my', baseTime)).toBe('လွန်ခဲ့သော နာရီ 2 ခန့်က');
    });
  });

  describe('Edge cases and invalid inputs', () => {
    it('should handle invalid date gracefully in English', () => {
      expect(formatRelativeTime('invalid-date', 'en', baseTime)).toBe('Invalid date');
    });

    it('should handle invalid date gracefully in Burmese', () => {
      expect(formatRelativeTime('invalid-date', 'my', baseTime)).toBe('မသိရှိရပါ');
    });
  });
});
