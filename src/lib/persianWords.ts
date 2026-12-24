const ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
const TEENS = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
const TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const HUNDREDS = ['', 'صد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
const SCALES = ['', 'هزار', 'میلیون', 'میلیارد', 'تریلیون'];

const underThousand = (number: number): string => {
  if (number === 0) return '';
  const hundred = Math.floor(number / 100);
  const remainder = number % 100;
  const parts: string[] = [];
  if (hundred) parts.push(HUNDREDS[hundred]);
  if (remainder >= 10 && remainder < 20) {
    parts.push(TEENS[remainder - 10]);
  } else {
    const ten = Math.floor(remainder / 10);
    const one = remainder % 10;
    if (ten) parts.push(TENS[ten]);
    if (one) parts.push(ONES[one]);
  }
  return parts.join(' و ');
};

export function numberToPersianWords(value: number): string {
  const rounded = Math.max(0, Math.floor(Number(value) || 0));
  if (rounded === 0) return 'صفر';
  const parts: string[] = [];
  let remainder = rounded;
  let scaleIndex = 0;
  while (remainder > 0 && scaleIndex < SCALES.length) {
    const chunk = remainder % 1000;
    if (chunk) {
      const chunkWords = underThousand(chunk);
      parts.unshift(`${chunkWords}${SCALES[scaleIndex] ? ` ${SCALES[scaleIndex]}` : ''}`);
    }
    remainder = Math.floor(remainder / 1000);
    scaleIndex += 1;
  }
  return parts.join(' و ');
}
