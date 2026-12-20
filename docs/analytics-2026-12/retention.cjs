const fs = require('fs');
const STAT = "C:\\Users\\XE\\.dsh\\attachments\\v1\\files\\92\\929343c2808019731e79725ad9653e6412dbd11b365be992500b6c3665e43544\\G6_v_2THeKfbeMzfdcGNWlmTPyFJ6LgvrDsRJlXrphQFgKGMXte4r5sip7iSGNMEvho-8tjafJPEbm6RKKW_JLurVvYGBRmTgrdD_awZ85ZVilQUC8AR_qw.csv";
function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i+1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); cur = ''; rows.push(row); row = []; } else if (c !== '\r') cur += c; }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  const head = rows.shift().map(h => h.replace(/^\uFEFF/, '').trim());
  return rows.filter(r => r.some(v => v !== '')).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
const n = v => Number(v || 0), sum = a => a.reduce((x, y) => x + y, 0);
const f = (x, d = 2) => x.toFixed(d);
const WD = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
const dow = d => WD[(new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7];
const sta = parseCsv(fs.readFileSync(STAT, 'utf8'));

const rows = sta.map(r => ({ d: r['Дата'], m: n(r.members), v: n(r.views), i: n(r.install), del: n(r.delete) }));
console.log('дата        дн  members install  возвр*  views  views/member  install/member');
let totRet = 0, totM = 0;
for (const x of rows) {
  const ret = Math.max(0, x.m - x.i); totRet += ret; totM += x.m;
  console.log(`${x.d}  ${dow(x.d)}  ${String(x.m).padStart(6)} ${String(x.i).padStart(7)} ${String(ret).padStart(7)} ${String(x.v).padStart(6)} ${f(x.v / (x.m || 1)).padStart(13)} ${f(x.i / (x.m || 1) * 100, 0).padStart(14)}%`);
}
console.log(`\nвозвратные визиты (members - install): ${totRet} из ${totM} = ${f(totRet / totM * 100, 1)}%`);
console.log(`новые (install): 45 = ${f(45 / totM * 100, 1)}%`);

console.log('\nпо дням недели (суммы):');
for (let k = 0; k < 7; k++) {
  const g = rows.filter(x => dow(x.d) === WD[k]);
  if (!g.length) continue;
  console.log(`  ${WD[k]}: дней ${String(g.length).padStart(2)}  members ${String(sum(g.map(x => x.m))).padStart(4)}  views ${String(sum(g.map(x => x.v))).padStart(4)}  install ${String(sum(g.map(x => x.i))).padStart(3)}  views/день ${f(sum(g.map(x => x.v)) / g.length, 1)}`);
}

console.log('\nзатухание после пика 23.11 (окно 7 дней):');
const pk = rows.findIndex(x => x.d === '2026-11-23');
[0, 1, 2, 3].forEach(w => {
  const g = rows.slice(pk + w * 7, pk + w * 7 + 7);
  if (!g.length) return;
  console.log(`  нед ${w + 1} (${g[0].d}..${g[g.length-1].d}): members ${String(sum(g.map(x => x.m))).padStart(4)}  views ${String(sum(g.map(x => x.v))).padStart(4)}  install ${String(sum(g.map(x => x.i))).padStart(3)}`);
});

console.log('\nдоля дней без новых установок:');
const noInst = rows.filter(x => x.i === 0 && x.m > 0);
console.log(`  ${noInst.length} из ${rows.filter(x => x.m > 0).length} активных дней (${f(noInst.length / rows.filter(x => x.m > 0).length * 100, 0)}%)`);
console.log(`  в эти дни members ${sum(noInst.map(x => x.m))} = ${f(sum(noInst.map(x => x.m)) / totM * 100, 0)}% всей аудитории`);

console.log('\nпоследние 10 дней: доля install в members');
rows.slice(-10).forEach(x => console.log(`  ${x.d}  members ${String(x.m).padStart(3)}  install ${String(x.i).padStart(2)}  ->  ${x.m ? f(x.i / x.m * 100, 0) : 0}%`));
