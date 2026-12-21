import { BadRequestException } from '@nestjs/common';

export const shiftHeader = 'personalNo;weekStart;workSchedule';
export type ShiftError = {
  line: number;
  code:
    | 'header'
    | 'columns'
    | 'week'
    | 'employee'
    | 'schedule'
    | 'duplicate'
    | 'empty'
    | 'limit';
};
export function invalidShiftRows(errors: ShiftError[]): never {
  throw new BadRequestException({
    message: 'Invalid shift plan',
    code: 'SHIFT_ROWS',
    errors,
  });
}

/** One record per line; support quoted semicolons and doubled quotes. */
function fields(line: string): string[] | null {
  const values: string[] = [];
  let i = 0;
  while (i <= line.length) {
    let value = '';
    if (line[i] === '"') {
      i++;
      let closed = false;
      while (i < line.length) {
        if (line[i] !== '"') {
          value += line[i++];
          continue;
        }
        if (line[i + 1] === '"') {
          value += '"';
          i += 2;
          continue;
        }
        i++;
        closed = true;
        break;
      }
      if (!closed || (i < line.length && line[i] !== ';')) return null;
    } else {
      while (i < line.length && line[i] !== ';') {
        if (line[i] === '"') return null;
        value += line[i++];
      }
    }
    values.push(value.trim());
    if (values.length > 3) return null;
    i++;
  }
  return values.length === 3 ? values : null;
}

export function parseShifts(csv: string, week: string) {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  if (lines[0]?.trim() !== shiftHeader)
    invalidShiftRows([{ line: 1, code: 'header' }]);
  const rows: { line: number; personalNo: string; name: string }[] = [];
  const errors: ShiftError[] = [];
  let records = 0;
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const line = i + 1;
    if (++records > 500) invalidShiftRows([{ line, code: 'limit' }]);
    const values = fields(lines[i]);
    if (!values) {
      errors.push({ line, code: 'columns' });
      continue;
    }
    const [personalNo, start, name] = values;
    if (start !== week) errors.push({ line, code: 'week' });
    rows.push({ line, personalNo, name });
  }
  if (!rows.length && !errors.length) errors.push({ line: 2, code: 'empty' });
  return { rows, errors };
}
