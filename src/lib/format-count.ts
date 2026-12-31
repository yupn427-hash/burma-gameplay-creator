const BURMESE_DIGITS: Record<string, string> = {
  "0": "၀",
  "1": "၁",
  "2": "၂",
  "3": "၃",
  "4": "၄",
  "5": "၅",
  "6": "၆",
  "7": "၇",
  "8": "၈",
  "9": "၉",
};

function toBurmeseDigits(str: string): string {
  return str.replace(/[0-9]/g, (digit) => BURMESE_DIGITS[digit] ?? digit);
}

export function formatCompactCount(value: number, locale: "en" | "my" = "en"): string {
  const zeroStr = locale === "my" ? "၀" : "0";

  if (Number.isNaN(value) || !Number.isFinite(value)) {
    return zeroStr;
  }

  const isNegative = value < 0;
  const absValue = Math.abs(value);

  let formatted = "";

  if (absValue < 1000) {
    formatted = Math.round(absValue).toString();
  } else if (absValue < 1_000_000) {
    const thousands = absValue / 1000;
    const rounded = Math.round(thousands * 10) / 10;
    formatted = `${rounded.toString()}K`;
  } else if (absValue < 1_000_000_000) {
    const millions = absValue / 1_000_000;
    const rounded = Math.round(millions * 10) / 10;
    formatted = `${rounded.toString()}M`;
  } else {
    const billions = absValue / 1_000_000_000;
    const rounded = Math.round(billions * 10) / 10;
    formatted = `${rounded.toString()}B`;
  }

  if (isNegative && formatted !== zeroStr) {
    formatted = `-${formatted}`;
  }

  if (locale === "my") {
    formatted = toBurmeseDigits(formatted);
  }

  return formatted;
}
