// Разбор статистики TraveltoSport: монетизация + аудитория
const fs = require('fs');

const MON = "C:\\Users\\XE\\.dsh\\attachments\\v1\\files\\5c\\5c75a0fc76895f2e17a8ad37b9618303f83e743e18ad9660d65506717baa5152\\app_monetization_2026-11-17_2026-12-17.csv";
const STAT = "C:\\Users\\XE\\.dsh\\attachments\\v1\\files\\92\\929343c2808019731e79725ad9653e6412dbd11b365be992500b6c3665e43544\\G6_v_2THeKfbeMzfdcGNWlmTPyFJ6LgvrDsRJlXrphQFgKGMXte4r5sip7iSGNMEvho-8tjafJPEbm6RKKW_JLurVvYGBRmTgrdD_awZ85ZVilQUC8AR_qw.csv";

function parseCsv(text) {
  const rows = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); cur = ''; rows.push(row); row = []; }
    else if (c !== '\r') cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  const head = rows.shift().map(h => h.replace(/^\uFEFF/, '').trim());
  return rows.filter(r => r.some(v => v !== '')).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

const n = v => Number(v || 0);
const sum = a => a.reduce((x, y) => x + y, 0);
const mean = a => sum(a) / a.length;
const median = a => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const f = (x, d = 2) => x.toFixed(d);
const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const dow = d => WD[(new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7];

const mon = parseCsv(fs.readFileSync(MON, 'utf8'));
const sta = parseCsv(fs.readFileSync(STAT, 'utf8'));

const out = [];
const P = s => { out.push(s); console.log(s); };

P('='.repeat(78));
P('1. МОНЕТИЗАЦИЯ (app_monetization 17.11 - 17.12.2026)');
P('='.repeat(78));
const mv = mon.map(r => ({ d: r['Дата'], v: n(r['Просмотры']), r: Number(r['Отчисления']) }));
const totV = sum(mv.map(x => x.v)), totR = sum(mv.map(x => x.r));
P(`дней с данными: ${mv.length}  период ${mv[0].d} .. ${mv[mv.length - 1].d}`);
P(`сумма просмотров: ${totV}   сумма отчислений: ${f(totR)} RUB`);
P(`среднесуточно: ${f(totV / mv.length, 1)} просмотров, ${f(totR / mv.length, 3)} RUB`);
P(`eCPM (RUB за 1000 просмотров): ${f(totR / totV * 1000)}`);
P(`доход с одного просмотра: ${f(totR / totV, 4)} RUB`);
P(`проекция: месяц(30д) ${f(totR / mv.length * 30)} RUB; год ${f(totR / mv.length * 365, 0)} RUB`);
P('');
P('по дням (дата, дн.нед, просмотры, RUB, eCPM):');
for (const x of mv) P(`  ${x.d} ${dow(x.d)}  ${String(x.v).padStart(5)}  ${f(x.r).padStart(6)}  ${f(x.r / x.v * 1000).padStart(7)}`);

P('');
P('недельные суммы (Пн-Вс):');
const weeks = new Map();
for (const x of mv) {
  const dt = new Date(x.d + 'T00:00:00Z');
  const k = new Date(dt.getTime() - ((dt.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
  const a = weeks.get(k) || { v: 0, r: 0 }; a.v += x.v; a.r += x.r; weeks.set(k, a);
}
let prevR = null;
for (const k of [...weeks.keys()].sort()) {
  const { v, r } = weeks.get(k);
  const delta = prevR === null ? '' : `  Δотчисл ${r - prevR >= 0 ? '+' : ''}${f(r - prevR)} (${(r / prevR - 1) * 100 >= 0 ? '+' : ''}${f((r / prevR - 1) * 100, 0)}%)`;
  P(`  нед. ${k}  просмотры ${String(v).padStart(5)}  RUB ${f(r).padStart(6)}  eCPM ${f(v ? r / v * 1000 : 0).padStart(6)}${delta}`);
  prevR = r;
}
const half = mv.length >> 1, h1 = mv.slice(0, half), h2 = mv.slice(half);
const v1 = sum(h1.map(x => x.v)), r1 = sum(h1.map(x => x.r)), v2 = sum(h2.map(x => x.v)), r2 = sum(h2.map(x => x.r));
P('');
P(`первая половина (${h1[0].d}..${h1[h1.length - 1].d}): ${v1} просм., ${f(r1)} RUB, eCPM ${f(r1 / v1 * 1000)}`);
P(`вторая половина (${h2[0].d}..${h2[h2.length - 1].d}): ${v2} просм., ${f(r2)} RUB, eCPM ${f(r2 / v2 * 1000)}`);
P(`тренд: просмотры ${f((v2 / v1 - 1) * 100, 0)}%, отчисления ${f((r2 / r1 - 1) * 100, 0)}%`);
P(`медиана дневного дохода: ${f(median(mv.map(x => x.r)))} RUB (среднее ${f(mean(mv.map(x => x.r)))})`);
const best = mv.reduce((a, b) => b.r > a.r ? b : a);
P(`лучший день: ${best.d} — ${f(best.r)} RUB; дней с доходом < 0.5 RUB: ${mv.filter(x => x.r < 0.5).length} из ${mv.length}`);
const zeroR = mv.filter(x => x.v < 5).length;
P(`дней с менее чем 5 просмотров: ${zeroR}`);
P(`разброс eCPM: min ${f(Math.min(...mv.map(x => x.r / x.v * 1000)))} / max ${f(Math.max(...mv.map(x => x.r / x.v * 1000)))}`);

P('');
P('='.repeat(78));
P('2. АУДИТОРИЯ И ВОРОНКА (G6_...csv)');
P('='.repeat(78));
const col = name => sta.map(r => n(r[name]));
const mem = col('members'), vw = col('views'), ins = col('install'), del = col('delete');
const sd = sta.map(r => r['Дата']);
P(`дней: ${sta.length}  период ${sd[0]} .. ${sd[sd.length - 1]}`);
P(`ИТОГО: members ${sum(mem)}, views ${sum(vw)}, install ${sum(ins)}, delete ${sum(del)}`);
P(`активных дней (views>0): ${vw.filter(x => x > 0).length} из ${vw.length}; дней с 0 просмотров: ${vw.filter(x => x === 0).length}`);
P(`среднесуточно: members ${f(mean(mem), 1)}, views ${f(mean(vw), 1)}, install ${f(mean(ins))}, delete ${f(mean(del))}`);
P(`views на member в день: ${f(sum(vw) / sum(mem))}`);
P(`install -> member: ${sum(ins) ? f(sum(mem) / sum(ins) * 100, 1) : '0'}%  (install ${sum(ins)}, members ${sum(mem)})`);
P(`delete/member: ${sum(mem) ? f(sum(del) / sum(mem) * 100, 1) : '0'}%`);

const ages = ['<17', '18-24', '25-34', '35-44', '45-54', '55-64', '65->'];
P('');
P('демография members (сумма за период):');
const gm = sum(col('members, мужчины')), gf = sum(col('members, женщины'));
P(`  мужчины ${gm} (${f(gm / sum(mem) * 100, 1)}%), женщины ${gf} (${f(gf / sum(mem) * 100, 1)}%)`);
for (const a of ages) {
  const t = sum(col(`members, ${a}`)), m = sum(col(`members, мужчины, ${a}`)), w = sum(col(`members, женщины, ${a}`));
  P(`    ${a.padStart(6)}: ${String(t).padStart(4)} (${f(t / sum(mem) * 100, 1).padStart(5)}%)  м ${String(m).padStart(3)} / ж ${String(w).padStart(3)}  ${'#'.repeat(Math.round(t / sum(mem) * 60))}`);
}
P('');
P('демография views (сумма за период):');
const gmv = sum(col('views, мужчины')), gfv = sum(col('views, женщины'));
P(`  мужчины ${gmv} (${f(gmv / sum(vw) * 100, 1)}%), женщины ${gfv} (${f(gfv / sum(vw) * 100, 1)}%)`);
for (const a of ages) {
  const t = sum(col(`views, ${a}`));
  P(`    ${a.padStart(6)}: ${String(t).padStart(5)} (${f(t / sum(vw) * 100, 1).padStart(5)}%)  м ${String(sum(col(`views, мужчины, ${a}`))).padStart(5)} / ж ${String(sum(col(`views, женщины, ${a}`))).padStart(5)}`);
}
P('');
P('install по возрасту:');
for (const a of ages) P(`    ${a.padStart(6)}: ${String(sum(col(`install, ${a}`))).padStart(3)}`);
P('');
P('install по полу:');
P(`    мужчины ${sum(col('install, мужчины'))}, женщины ${sum(col('install, женщины'))}`);
P('');
P('дни с ненулевыми install/delete:');
let anyRow = false;
sta.forEach((r, i) => { if (ins[i] || del[i]) { anyRow = true; P(`  ${sd[i]}  install ${String(ins[i]).padStart(3)}  delete ${String(del[i]).padStart(3)}  members ${String(mem[i]).padStart(3)}  views ${String(vw[i]).padStart(4)}`); } });
if (!anyRow) P('  (нет)');
P('');
P('топ-8 дней по views:');
[...vw.keys()].sort((a, b) => vw[b] - vw[a]).slice(0, 8).forEach(i => P(`  ${sd[i]} ${dow(sd[i])}  views ${String(vw[i]).padStart(4)}  members ${String(mem[i]).padStart(3)}  install ${String(ins[i]).padStart(3)}`));

const monByDate = new Map(mv.map(x => [x.d, x.v]));
const pairs = sd.map((d, i) => [monByDate.get(d), vw[i]]).filter(([a, b]) => a > 0 && b > 0);
if (pairs.length > 2) {
  const xs = pairs.map(p => p[0]), ys = pairs.map(p => p[1]);
  const mx = mean(xs), my = mean(ys);
  const num = sum(pairs.map(([a, b]) => (a - mx) * (b - my)));
  const den = Math.sqrt(sum(xs.map(a => (a - mx) ** 2)) * sum(ys.map(b => (b - my) ** 2)));
  P('');
  P(`корреляция "Просмотры"(монетизация) и "views"(статистика): r = ${f(num / den, 3)} на ${pairs.length} общих днях`);
  P(`  сумма монетизации ${sum(xs)}, сумма статистики ${sum(ys)} — расхождение ${f((sum(ys) / sum(xs) - 1) * 100, 1)}%`);
  P(`  средний доход на один app-view: ${f(totR / sum(ys), 5)} RUB  ->  ${f(totR / sum(ys) * 1000)} RUB за 1000 app-views`);
}
P('');
P('ПОСЛЕДНИЕ 7 ДНЕЙ (12-11 .. 12-17) против ПИКА (11-23 .. 11-29):');
const last7 = sta.slice(-7), peak = sta.slice(6, 13);
P(`  последние 7 дней: views ${sum(last7.map(r => n(r.views)))}, members ${sum(last7.map(r => n(r.members)))}, install ${sum(last7.map(r => n(r.install)))}`);
P(`  неделя пика:      views ${sum(peak.map(r => n(r.views)))}, members ${sum(peak.map(r => n(r.members)))}, install ${sum(peak.map(r => n(r.install)))}`);
const l7v = sum(last7.map(r => n(r.views))), pkv = sum(peak.map(r => n(r.views)));
P(`  падение views: ${f((l7v / pkv - 1) * 100, 0)}%`);

fs.writeFileSync(__dirname + '\\report.txt', out.join('\n'), 'utf8');
