/**
 * Formats a given date into a human-readable relative time string.
 * Supports English ('en') and Burmese ('my') locales.
 */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

export function formatRelativeTime(
  date: Date | string | number,
  locale: 'my' | 'en' = 'en',
  now: Date | string | number = new Date()
): string {
  const targetDate = new Date(date);
  const nowDate = new Date(now);

  if (isNaN(targetDate.getTime()) || isNaN(nowDate.getTime())) {
    return locale === 'my' ? 'မသိရှိရပါ' : 'Invalid date';
  }

  const elapsed = nowDate.getTime() - targetDate.getTime();
  const absElapsed = Math.abs(elapsed);
  const isFuture = elapsed < 0;

  if (absElapsed < MINUTE) {
    if (locale === 'my') {
      return isFuture ? 'ခဏအကြာတွင်' : 'ယခုလေးတင်';
    }
    return isFuture ? 'in a few seconds' : 'just now';
  }

  const minutes = Math.floor(absElapsed / MINUTE);
  if (minutes < 60) {
    if (locale === 'my') {
      return isFuture
        ? `နောက်ထပ် မိနစ် ${minutes} အကြာတွင်`
        : `လွန်ခဲ့သော မိနစ် အနည်းငယ်က`
        ;
    }
    return isFuture
      ? `in ${minutes} minute${minutes > 1 ? 's' : ''}`
      : `${minutes} minute${minutes > 1 ? 's' : ''} ago`;
  }

  const hours = Math.floor(absElapsed / HOUR);
  if (hours < 24) {
    if (locale === 'my') {
      return isFuture
        ? `နောက်ထပ် နာရီ ${hours} အကြာတွင်`
        : `လွန်ခဲ့သော နာရီ ${hours} ခန့်က`
        ;
    }
    return isFuture
      ? `in ${hours} hour${hours > 1 ? 's' : ''}`
      : `${hours} hour${hours > 1 ? 's' : ''} ago`;
  }

  const days = Math.floor(absElapsed / DAY);
  if (days < 7) {
    if (locale === 'my') {
      return isFuture
        ? `နောက်ထပ် ရက် ${days} အကြာတွင်`
        : `လွန်ခဲ့သော ရက် ${days} ခန့်က`
        ;
    }
    return isFuture
      ? `in ${days} day${days > 1 ? 's' : ''}`
      : `${days} day${days > 1 ? 's' : ''} ago`;
  }

  const weeks = Math.floor(absElapsed / WEEK);
  if (weeks < 4) {
    if (locale === 'my') {
      return isFuture
        ? `နောက်ထပ် ပတ် ${weeks} အကြာတွင်`
        : `လွန်ခဲ့သော ပတ် ${weeks} ခန့်က`
        ;
    }
    return isFuture
      ? `in ${weeks} week${weeks > 1 ? 's' : ''}`
      : `${weeks} week${weeks > 1 ? 's' : ''} ago`;
  }

  const months = Math.floor(absElapsed / MONTH);
  if (months < 12) {
    if (locale === 'my') {
      return isFuture
        ? `နောက်ထပ် လ ${months} အကြာတွင်`
        : `လွန်ခဲ့သော လ ${months} ခန့်က`
        ;
    }
    return isFuture
      ? `in ${months} month${months > 1 ? 's' : ''}`
      : `${months} month${months > 1 ? 's' : ''} ago`;
  }

  const years = Math.floor(absElapsed / YEAR);
  if (locale === 'my') {
    return isFuture
      ? `နောက်ထပ် နှစ် ${years} အကြာတွင်`
      : `လွန်ခဲ့သော နှစ် ${years} ခန့်က`
      ;
  }
  return isFuture
    ? `in ${years} year${years > 1 ? 's' : ''}`
    : `${years} year${years > 1 ? 's' : ''} ago`;
}
