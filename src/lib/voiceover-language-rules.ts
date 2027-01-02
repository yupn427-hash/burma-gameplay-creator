export const BURMESE_GAMING_TERMINOLOGY_RULES = [
  "For Burmese, translate explanations only. Preserve supplied game, hero, player, map, item, skill, ability names and proper nouns exactly (Latin spelling, case, spaces, digits); never translate or transliterate them.",
  "Keep gaming terms in English: Skill 1/2/3 (not Burmese words/numerals), Damage, DEF, ATK, HP, Cooldown, Range, Build, Combo, Buff, Stun, Lane, Gank, Team Fight, etc. Use natural Burmese around them; never invent localized names."
].join("\n");

const BURMESE_DIGITS: Record<string, string> = {
  '0': '၀',
  '1': '၁',
  '2': '၂',
  '3': '၃',
  '4': '၄',
  '5': '၅',
  '6': '၆',
  '7': '၇',
  '8': '၈',
  '9': '၉',
};

/**
 * Converts standard ASCII digits (0-9) in a string, number, or Date into Burmese digits.
 * For example, "2027-01-01" becomes "၂၀၂၇-၀၁-၀၁".
 */
export function formatBurmeseNumberOrDate(input: string | number | Date): string {
  let strVal: string;

  if (input instanceof Date) {
    const year = input.getFullYear();
    const month = String(input.getMonth() + 1).padStart(2, '0');
    const day = String(input.getDate()).padStart(2, '0');
    strVal = `${year}-${month}-${day}`;
  } else {
    strVal = String(input);
  }

  return strVal.replace(/[0-9]/g, (digit) => BURMESE_DIGITS[digit] ?? digit);
}
