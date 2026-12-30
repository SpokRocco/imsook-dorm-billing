export const THAI_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

export function getMonthNumber(monthName) {
  const idx = THAI_MONTHS.indexOf((monthName || '').trim());
  return idx >= 0 ? idx + 1 : 11;
}

export function toThaiBahtText(amount) {
  if (amount === null || amount === undefined || isNaN(amount)) return '';
  const num = Number(amount);
  if (num === 0) return 'ศูนย์บาทถ้วน';
  const isNegative = num < 0;
  const absNum = Math.abs(num).toFixed(2);
  const [intPart, decPart] = absNum.split('.');

  const thaiNums = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
  const thaiUnits = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน', 'ล้าน'];

  function convertInteger(str) {
    let res = '';
    const len = str.length;
    for (let i = 0; i < len; i++) {
      const digit = parseInt(str[i], 10);
      const pos = len - i - 1;
      const unitPos = pos % 6;
      if (digit !== 0) {
        if (unitPos === 1 && digit === 1) {
          res += 'สิบ';
        } else if (unitPos === 1 && digit === 2) {
          res += 'ยี่สิบ';
        } else if (unitPos === 0 && digit === 1 && len > 1 && str[i - 1] !== '0') {
          res += 'เอ็ด';
        } else {
          res += thaiNums[digit] + thaiUnits[unitPos];
        }
      }
      if (unitPos === 0 && pos > 0) {
        res += 'ล้าน';
      }
    }
    return res;
  }

  let result = isNegative ? 'ลบ' : '';
  if (parseInt(intPart, 10) > 0) {
    result += convertInteger(intPart) + 'บาท';
  }
  if (parseInt(decPart, 10) === 0) {
    result += 'ถ้วน';
  } else {
    result += convertInteger(decPart) + 'สตางค์';
  }
  return result;
}

const THAI_TO_ARABIC_MAP = {
  '๐': '0', '๑': '1', '๒': '2', '๓': '3', '๔': '4',
  '๕': '5', '๖': '6', '๗': '7', '๘': '8', '๙': '9'
};

export function toArabicDigits(val) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/[๐-๙]/g, (ch) => THAI_TO_ARABIC_MAP[ch] || ch);
}

export function formatThaiDateArabic(dateInput = new Date(), options = { day: 'numeric', month: 'short', year: 'numeric' }) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(d.getTime())) return '-';
  return toArabicDigits(d.toLocaleDateString('th-TH-u-nu-latn', options));
}

export function formatThaiDateTimeArabic(dateInput) {
  if (!dateInput) return '-';
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(d.getTime())) return '-';
  return toArabicDigits(
    d.toLocaleString('th-TH-u-nu-latn', {
      day: '2-digit',
      month: 'short',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  );
}

export function formatNumber(val) {
  if (val === null || val === undefined || val === '') return '';
  const n = Number(toArabicDigits(val));
  if (isNaN(n)) return toArabicDigits(val);
  return toArabicDigits(n.toLocaleString('en-US'));
}

export function formatCurrency(val) {
  if (val === null || val === undefined || isNaN(Number(toArabicDigits(val)))) return '0';
  return toArabicDigits(Number(toArabicDigits(val)).toLocaleString('en-US', { maximumFractionDigits: 2 }));
}
