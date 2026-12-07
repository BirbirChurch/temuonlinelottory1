export const ETHIOPIAN_MONTHS = [
  'መስከረም',
  'ጥቅምት',
  'ኅዳር',
  'ታኅሣሥ',
  'ጥር',
  'የካቲት',
  'መጋቢት',
  'ሚያዝያ',
  'ግንቦት',
  'ሰኔ',
  'ሐምሌ',
  'ነሐሴ',
  'ጳጉሜን',
] as const;

export const ETHIOPIAN_WEEKDAYS = [
  'እሑድ',
  'ሰኞ',
  'ማክሰኞ',
  'ረቡዕ',
  'ሐሙስ',
  'ዓርብ',
  'ቅዳሜ',
] as const;

export interface EthiopianDateTime {
  year: number;
  month: number;
  monthName: string;
  day: number;
  weekdayName: string;
  ethHour: number;
  minute: number;
  second: number;
  periodName: string;
  formattedDate: string;
  formattedDateShort: string;
  formattedTime: string;
  formattedTimeWithSeconds: string;
}

function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const yy = year + 4800 - a;
  const mm = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * mm + 2) / 5) +
    365 * yy +
    Math.floor(yy / 4) -
    Math.floor(yy / 100) +
    Math.floor(yy / 400) -
    32045
  );
}

function jdnToEthiopic(jdn: number): { year: number; month: number; day: number } {
  const r = (jdn - 1723856) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const year =
    4 * Math.floor((jdn - 1723856) / 1461) +
    Math.floor(r / 365) -
    Math.floor(r / 1460);
  const month = Math.floor(n / 30) + 1;
  const day = (n % 30) + 1;
  return { year, month, day };
}

function getAddisParts(date: Date): {
  year: number;
  month: number;
  day: number;
  hour24: number;
  minute: number;
  second: number;
  weekdayIndex: number;
} {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Addis_Ababa',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      weekday: 'short',
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const getVal = (type: string): string => parts.find((p) => p.type === type)?.value ?? '0';
    const weekdayMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const rawHour = Number(getVal('hour'));
    return {
      year: Number(getVal('year')),
      month: Number(getVal('month')),
      day: Number(getVal('day')),
      hour24: rawHour === 24 ? 0 : rawHour,
      minute: Number(getVal('minute')),
      second: Number(getVal('second')),
      weekdayIndex: weekdayMap[getVal('weekday')] ?? date.getDay(),
    };
  } catch {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      hour24: date.getHours(),
      minute: date.getMinutes(),
      second: date.getSeconds(),
      weekdayIndex: date.getDay(),
    };
  }
}

function getEthiopianPeriod(hour24: number): string {
  if (hour24 >= 0 && hour24 < 6) return 'ሌሊት';
  if (hour24 >= 6 && hour24 < 12) return 'ጠዋት';
  if (hour24 >= 12 && hour24 < 18) return 'ከሰዓት';
  return 'ምሽት';
}

export function getEthiopianDateTime(date: Date = new Date()): EthiopianDateTime {
  const parts = getAddisParts(date);
  const jdn = gregorianToJdn(parts.year, parts.month, parts.day);
  const eth = jdnToEthiopic(jdn);

  // Ethiopian clock starts 6 hours behind standard 24h clock (06:00 -> 12:00, 07:00 -> 1:00)
  const shifted = (parts.hour24 + 18) % 12;
  const ethHour = shifted === 0 ? 12 : shifted;
  const periodName = getEthiopianPeriod(parts.hour24);

  const monthName = ETHIOPIAN_MONTHS[eth.month - 1] ?? 'መስከረም';
  const weekdayName = ETHIOPIAN_WEEKDAYS[parts.weekdayIndex] ?? 'ሰኞ';

  const pad = (n: number) => String(n).padStart(2, '0');
  const formattedDate = `${weekdayName}፣ ${monthName} ${eth.day} ቀን ${eth.year} ዓ.ም`;
  const formattedDateShort = `${monthName} ${eth.day}፣ ${eth.year} ዓ.ም`;
  const formattedTime = `${periodName} ${ethHour}:${pad(parts.minute)}`;
  const formattedTimeWithSeconds = `${periodName} ${ethHour}:${pad(parts.minute)}:${pad(parts.second)}`;

  return {
    year: eth.year,
    month: eth.month,
    monthName,
    day: eth.day,
    weekdayName,
    ethHour,
    minute: parts.minute,
    second: parts.second,
    periodName,
    formattedDate,
    formattedDateShort,
    formattedTime,
    formattedTimeWithSeconds,
  };
}

export function formatBirr(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${safe.toLocaleString('en-US', { maximumFractionDigits: 2 })} ብር`;
}
