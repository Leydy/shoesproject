const UNITS = ['', 'UNO', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ',
  'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISÉIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE', 'VEINTE',
  'VEINTIUNO', 'VEINTIDÓS', 'VEINTITRÉS', 'VEINTICUATRO', 'VEINTICINCO', 'VEINTISÉIS', 'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE'];
const TENS = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
const HUNDREDS = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS',
  'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];

function belowThousand(n: number): string {
  if (n === 100) return 'CIEN';
  const h = Math.floor(n / 100);
  const rest = n % 100;
  let out = HUNDREDS[h];
  if (rest > 0) {
    const part = rest < 30 ? UNITS[rest] : TENS[Math.floor(rest / 10)] + (rest % 10 ? ' Y ' + UNITS[rest % 10] : '');
    out = (out ? out + ' ' : '') + part;
  }
  return out;
}

function integerToWords(n: number): string {
  if (n === 0) return 'CERO';
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (millions) parts.push(millions === 1 ? 'UN MILLÓN' : integerToWords(millions).replace(/UNO$/, 'UN') + ' MILLONES');
  if (thousands) parts.push(thousands === 1 ? 'MIL' : belowThousand(thousands).replace(/UNO$/, 'UN') + ' MIL');
  if (rest) parts.push(belowThousand(rest));
  return parts.join(' ');
}

/** Importe en letras para comprobantes: 1850.5 → "MIL OCHOCIENTOS CINCUENTA CON 50/100 SOLES". */
export function amountInWords(amount: number): string {
  const cents = Math.round(amount * 100);
  const int = Math.floor(cents / 100);
  const dec = String(cents % 100).padStart(2, '0');
  return `${integerToWords(int)} CON ${dec}/100 SOLES`;
}
