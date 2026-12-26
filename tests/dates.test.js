import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCivilDate,validCivilDate,civilDate,isLeapYear,daysInMonth,addCivilDays,addCivilMonths,
  isoWeekday,startOfWeek,formatCivilDate,parseLocalDateTime,normalizeLocalDateTime,addLocalDays,
  validInstant,validTimeZone,possibleInstants,resolveLocalDateTime,instantToLocal,civilDateInZone,
  todayInZone,formatInstant
} from '../js/data/dates.js';

test('civil dates reject normalised/impossible dates and support Gregorian leap years',()=>{
  for(const v of ['2026-02-29','1900-02-29','2024-04-31','2024-13-01','2024-00-01','0000-01-01','2024-01-00','2024-1-01','2024-01-01T00:00:00Z',null])assert(!validCivilDate(v),String(v));
  assert(validCivilDate('0001-01-01'));assert(validCivilDate('2000-02-29'));assert(validCivilDate('2024-02-29'));
  assert(isLeapYear(2000));assert(!isLeapYear(1900));assert.equal(daysInMonth(2024,2),29);
  assert.deepEqual(parseCivilDate('2024-02-29'),{year:2024,month:2,day:29});
  assert.equal(civilDate(1,1,1),'0001-01-01');
});
test('date arithmetic, month clamp, Monday-start weeks and boundaries',()=>{
  assert.equal(addCivilDays('2024-02-28',1),'2024-02-29');
  assert.equal(addCivilDays('2024-02-29',1),'2024-03-01');
  assert.equal(addCivilDays('2026-01-01',-1),'2025-12-31');
  assert.equal(addCivilMonths('2024-01-31',1),'2024-02-29');
  assert.equal(addCivilMonths('2025-03-31',-1),'2025-02-28');
  assert.equal(addCivilMonths('2026-12-31',1),'2027-01-31');
  assert.equal(isoWeekday('2026-12-21'),1);
  assert.equal(startOfWeek('2026-12-27'),'2026-12-21');
  assert.equal(startOfWeek('2026-12-27',7),'2026-12-27');
  assert.throws(()=>addCivilDays('0001-01-01',-1));
  assert.throws(()=>addCivilMonths('9999-12-01',1));
});
test('date-only display remains independent of time zones; instant labels follow explicit zone',()=>{
  assert.equal(formatCivilDate('2026-03-29',{day:'numeric',month:'long',year:'numeric',timeZone:'Pacific/Honolulu'}),'29 March 2026');
  assert.equal(civilDateInZone('2026-03-29T00:00:00.000Z','Pacific/Honolulu'),'2026-03-28');
  const now=new Date('2026-12-26T23:30:00.000Z');
  assert.equal(todayInZone('Asia/Tokyo',now),'2026-12-27');
  assert.equal(todayInZone('Europe/London',now),'2026-12-26');
  assert.equal(formatInstant('2026-07-01T17:03:00.000Z','Europe/London',{hour:'2-digit',minute:'2-digit'}),'18:03');
});
test('time and instant input validation',()=>{
  for(const value of ['2026-01-01T24:00','2026-01-01T23:60','2026-01-01T23:59:60','2026-02-30T09:00','2026-01-01T09:00Z'])assert.throws(()=>parseLocalDateTime(value));
  assert.equal(normalizeLocalDateTime('2026-01-01T09:00'),'2026-01-01T09:00:00');
  assert(!validInstant('2026-02-30T09:00:00.000Z'));assert(!validInstant('2026-01-01T09:00:00Z'));
  assert(!validTimeZone('Mars/Olympus'));assert(!validTimeZone('+01:00'));assert(validTimeZone('Europe/London'));
});
test('UK spring gap is rejected and autumn fold is explicitly disambiguated',()=>{
  assert.deepEqual(possibleInstants('2026-03-29T01:30','Europe/London'),[]);
  for(const mode of ['reject','earlier','later'])assert.throws(()=>resolveLocalDateTime('2026-03-29T01:30','Europe/London',mode),{code:'nonexistent-local-time'});
  assert.deepEqual(possibleInstants('2026-10-25T01:30','Europe/London'),['2026-10-25T00:30:00.000Z','2026-10-25T01:30:00.000Z']);
  assert.throws(()=>resolveLocalDateTime('2026-10-25T01:30','Europe/London'),{code:'ambiguous-local-time'});
  assert.equal(resolveLocalDateTime('2026-10-25T01:30','Europe/London','earlier').instant,'2026-10-25T00:30:00.000Z');
  assert.equal(resolveLocalDateTime('2026-10-25T01:30','Europe/London','later').instant,'2026-10-25T01:30:00.000Z');
});
test('recurring local start stays at 09:00 across DST; elapsed UTC hour can change',()=>{
  const start='2026-03-28T09:00:00',next=addLocalDays(start,1);
  const a=resolveLocalDateTime(start,'Europe/London'),b=resolveLocalDateTime(next,'Europe/London');
  assert.equal(a.instant,'2026-03-28T09:00:00.000Z');
  assert.equal(b.instant,'2026-03-29T08:00:00.000Z');
  assert.equal(instantToLocal(b.instant,'Europe/London'),'2026-03-29T09:00:00');
  assert.equal(Date.parse(b.instant)-Date.parse(a.instant),23*3600000);
});
test('non-hour offsets, southern hemisphere fold, date-line skipped day and midnight',()=>{
  assert.equal(resolveLocalDateTime('2026-05-01T09:00','Asia/Kathmandu').instant,'2026-05-01T03:15:00.000Z');
  assert.equal(resolveLocalDateTime('2026-05-01T00:00','UTC').instant,'2026-05-01T00:00:00.000Z');
  assert.deepEqual(possibleInstants('2026-04-05T01:45','Australia/Lord_Howe'),['2026-04-04T14:45:00.000Z','2026-04-04T15:15:00.000Z']);
  assert.deepEqual(possibleInstants('2011-12-30T12:00','Pacific/Apia'),[]);
  assert.equal(resolveLocalDateTime('2026-01-01T00:30','America/New_York').instant,'2026-01-01T05:30:00.000Z');
});
