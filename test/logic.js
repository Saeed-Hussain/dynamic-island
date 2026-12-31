// Reminder times, sums, addresses and app matching.
const assert = require('assert');
const { parse, next } = require('../src/island/reminders').reminders;
const { calc, address, rank } = require('../src/island/search').search;

const now = new Date(2026, 11, 30, 13, 0); // a Wednesday, 1 in the afternoon
const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi);
const times = [
  ['call Ali at 5pm', 'call Ali', at(2026, 12, 30, 17)],
  ['call Ali at 5', 'call Ali', at(2026, 12, 30, 17)],
  ['call Ali at 11', 'call Ali', at(2026, 12, 30, 23) > now && at(2026, 12, 31, 11)],
  ['Remind me to call Ali at 5:30 pm', 'call Ali', at(2026, 12, 30, 17, 30)],
  ['at 17:45 leave', 'leave', at(2026, 12, 30, 17, 45)],
  ['wake up at 6am', 'wake up', at(2026, 12, 31, 6)],
  ['stand up at 06:15', 'stand up', at(2026, 12, 31, 6, 15)],
  ['check the oven in 20 minutes', 'check the oven', at(2026, 12, 30, 13, 20)],
  ['in half an hour drink water', 'drink water', at(2026, 12, 30, 13, 30)],
  ['in an hour call back', 'call back', at(2026, 12, 30, 14)],
  ['in 1.5 hours meeting', 'meeting', at(2026, 12, 30, 14, 30)],
  ['renew the domain in 3 days', 'renew the domain', at(2027, 1, 2, 13)],
  ['renew it in 2 weeks at 10am', 'renew it', at(2027, 1, 13, 10)],
  ['pay rent tomorrow', 'pay rent', at(2026, 12, 31, 9)],
  ['pay rent tomorrow at 5', 'pay rent', at(2026, 12, 31, 17)],
  ['gym tomorrow at 8', 'gym', at(2026, 12, 31, 8)],
  ['gym tomorrow morning', 'gym', at(2026, 12, 31, 9)],
  ['gym tomorrow morning at 7', 'gym', at(2026, 12, 31, 7)],
  ['tomorrow evening dinner', 'dinner', at(2026, 12, 31, 18)],
  ['movie tonight', 'movie', at(2026, 12, 30, 20)],
  ['movie tonight at 9', 'movie', at(2026, 12, 30, 21)],
  ['call home at 8 in the evening', 'call home', at(2026, 12, 30, 20)],
  ['lunch at noon', 'lunch', at(2026, 12, 31, 12)],
  ['meeting on friday at 10', 'meeting', at(2027, 1, 1, 10)],
  ['meeting friday 3pm', 'meeting', at(2027, 1, 1, 15)],
  ['meeting on wed at 9am', 'meeting', at(2027, 1, 6, 9)],
  ['report next monday', 'report', at(2027, 1, 4, 9)],
  ['visa on 5 jan at 11am', 'visa', at(2027, 1, 5, 11)],
  ['visa March 5th', 'visa', at(2027, 3, 5, 9)],
  ['take medicine every day at 8am', 'take medicine', at(2026, 12, 31, 8), 1],
  ['take medicine daily at 9pm', 'take medicine', at(2026, 12, 30, 21), 1],
  ['take medicine every morning', 'take medicine', at(2026, 12, 31, 9), 1],
  ['bins out every tuesday at 7pm', 'bins out', at(2027, 1, 5, 19), 7],
  ['submit today at 3pm', 'submit', at(2026, 12, 30, 15)],
  ['call the bank the day after tomorrow at 2', 'call the bank', at(2027, 1, 1, 14)],
];
for (const [input, text, due, every = 0] of times) {
  const r = parse(input, now);
  assert.deepEqual([r.text, new Date(r.due).toString(), r.every], [text, due.toString(), every], input);
}
for (const plain of ['buy milk', 'buy 5 eggs', 'prepare friday meeting', 'finish it today', 'look at 25% growth', 'may contain nuts', 'version 2.10 notes', 'room at 99', 'pay 31 february'])
  assert.deepEqual(parse(plain, now), { text: plain, due: 0, every: 0 }, plain);
assert.equal(next(at(2026, 12, 28, 8).getTime(), 1, now.getTime()), at(2026, 12, 31, 8).getTime());
assert.equal(next(at(2026, 12, 30, 12).getTime(), 7, now.getTime()), at(2027, 1, 6, 12).getTime());

const sums = {
  '2+2': 4, '2 + 3 * 4': 14, '(2+3)*4': 20, '10/4': 2.5, '2^10': 1024, '-5+3': -2, '3 x 4': 12, '1,250 * 2': 2500, '15% of 200': 30,
  '200 + 10%': 220, '200-10%': 180, '0.1+0.2': 0.3, '50%': 0.5, '-2^2': -4, '2*-3': -6, '7=': null, '12': null, '1/0': null, '2+': null,
  '(2+3': null, 'hello': null, '5 5+1': null, '1.2.3+1': null, '-7': null,
};
for (const [q, v] of Object.entries(sums)) assert.equal(calc(q), v, q);

assert.equal(address('github.com'), 'https://github.com/');
assert.equal(address('http://localhost:3000/x'), 'http://localhost:3000/x');
assert.equal(address('localhost:8080'), 'http://localhost:8080/');
for (const q of ['3.5', 'notes.txt', 'hello world.com', 'javascript:alert(1)', 'file:///c:/x', 'word', '1.2.3.4']) assert.equal(address(q), null, q);

const apps = ['Google Chrome', 'Visual Studio Code', 'Calculator', 'Notepad', 'Notepad++', 'Microsoft Edge', 'Control Panel', 'Character Map'].map((name) => ({ id: name, name }));
const first = (q) => (rank(apps, q)[0] || {}).name;
assert.deepEqual(['chr', 'code', 'calc', 'note', 'vsc', 'vs code', 'google chr', 'pad', 'zzz', ' '].map(first),
  ['Google Chrome', 'Visual Studio Code', 'Calculator', 'Notepad', 'Visual Studio Code', 'Visual Studio Code', 'Google Chrome', 'Notepad', undefined, undefined]);
console.log(`PASS  ${times.length} reminder phrases, ${Object.keys(sums).length} sums, addresses and app matching`);
