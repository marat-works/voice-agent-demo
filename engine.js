import { CATALOG } from './catalog.js';
import { FAQ, faqById } from './faq.js';
import { CITIES, cityOf, NAMES, known, meters as sayMeters, phone as sayPhone, plural, rubles as sayRubles, speakable } from './voice.js';

// ---------- Числа словами ----------
const NUM = {
  ноль: 0, один: 1, одна: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9,
  десять: 10, одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14, пятнадцать: 15, шестнадцать: 16,
  семнадцать: 17, восемнадцать: 18, девятнадцать: 19, двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50,
  шестьдесят: 60, семьдесят: 70, восемьдесят: 80, девяносто: 90, сто: 100, двести: 200, триста: 300, четыреста: 400,
  пятьсот: 500, шестьсот: 600, семьсот: 700, восемьсот: 800, девятьсот: 900,
};
const magnitude = n => (n >= 100 ? 3 : n >= 20 ? 2 : 1);

export function normalize(text) {
  const words = String(text).toLowerCase().replace(/ё/g, 'е')
    .replace(/(\d)[,.](\d)/g, '$1.$2').replace(/[^a-zа-я0-9.+*\s-]/g, ' ')
    .replace(/\.(?!\d)/g, ' ').split(/\s+/).filter(Boolean);
  const out = [];
  let cur = null, last = 0;
  const flush = () => { if (cur !== null) out.push(String(cur)); cur = null; last = 0; };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === 'полтора' || w === 'полторы') { flush(); out.push('1.5'); continue; }
    if (w === 'с' && words[i + 1]?.startsWith('половин')) {
      if (cur !== null) { cur += 0.5; flush(); } else if (/^\d+$/.test(out.at(-1))) out.push(`${out.pop()}.5`);
      i++; continue;
    }
    if (/^(?:тысяч|сотн)/.test(w)) {
      const one = /^(?:тысяч|сотн)[аяую]$/.test(w); // «тысяча» после другого числа начинает новое: «пять на шесть тысяча метров»
      const inSize = /^(?:на|по|х|x)$/.test(out.at(-2)) && /^\d+$/.test(out.at(-3));
      if (cur === null && !inSize && !one && /^\d+(?:\.\d+)?$/.test(out.at(-1))) cur = Number(out.pop());
      if (one && cur !== null && cur % 10 !== 1) flush();
      cur = Math.round((cur ?? 1) * (w[0] === 'т' ? 1000 : 100)); last = w[0] === 'т' ? 4 : 3; continue;
    }
    if (Object.hasOwn(NUM, w)) {
      const n = NUM[w], m = magnitude(n);
      if (cur !== null && n !== 0 && m < last && !(last === 2 && n >= 10)) cur += n;
      else { flush(); cur = n; }
      last = n === 0 || (n >= 10 && n < 20) ? 1 : m;
      continue;
    }
    flush(); out.push(w);
  }
  flush();
  return out.join(' ');
}

// ---------- Разбор реплики ----------
const MARKS = [
  [/ввг|вэвэгэ|вэ вэ гэ|в в г/, 'ВВГнг(А)-LS'],
  [/nym|нум|ным(?![а-я])|эн ю эм|нюм/, 'NYM'],
  [/пвс|пэвэс|пэ вэ эс/, 'ПВС'],
  [/(?:^| )сип|самонесущ/, 'СИП-4'],
  [/вббш|вбш|бронирован|в земл|под земл/, 'ВБбШв'],
];
const COMMANDS = [
  ['bye', /не ?интересно|отмен(?:ите|и|яй|яйте|а|ить)(?: |$)|передумал|(?:не надо|не нужно) ничего|ничего не надо|пока не нужно|ничего не нужно|не звоните|до свидания|отбой/],
  ['operator', /оператор|^(?:просто |давайте |нужен |тогда )?(?:менеджера?|человека?)$|(?:с|на|дайте|позовите|нужен) (?:\S+ )?менеджер|соедини|переключи|перезвоните|позвоните мне|с человеком/],
  ['repeat', /повтори|не расслыш|не понял|еще раз|громче|медленнее|плохо слышно|не слышно|не слышу/],
];
const YES = /(?:^| )(?:да|верно|правильно|все так|подтверждаю|ага|угу|конечно|точно|оформляй|оформляйте|отправляй|отправляйте|согласен|согласна|подходит|годится|отлично|хорошо|ок|давайте)(?: |$)/;
const NO = /(?:^| )(?:нет|неверно|неправильно|не так|не верно|ошибка|изменить|поменять)(?: |$)/;
const cap = s => s.replace(/(^|[\s-])([a-zа-яё])/g, (_, a, b) => a + b.toUpperCase());

function phoneFrom(t) {
  const runs = t.match(/\+?\d[\d\s-]{8,}\d/g) ?? [];
  for (const run of runs) { const phone = validPhone(run); if (phone) return { phone, run }; }
  return null;
}
// ---------- Имя и город: сначала убираем всё, что ими быть не может ----------
const set = v => new Set(v.split(' '));
const WHEN = /^(?:сегодня|завтра|послезавтра|срочно|срочная|срочную|быстро|быстрее|побыстрее|понедельник|вторник|сред[ау]|четверг|пятниц[ау]|суббот[ау]|воскресенье)$/;
const FILLER = set('да ага угу ок хорошо ладно конечно точно верно правильно все так подтверждаю давайте нет ну вот это я а и мне нам меня нас мой моя мое наш зовут имя можно просто запишите записывайте пишите звоните телефон номер тел нужна нужно нужен надо пожалуйста наверное здравствуйте алло спасибо доставка доставку доставить привезти привезите везти приедет город города г в во на до к по с из доставляете отправляете возите привезете объект объекта дачу дача стройку стройка домой дом офис адрес сдэк сдэком транспортной компанией тк говорил говорила сказал сказала уже');
const REFUSE = /(?:^| )(?:не|ни|что|как|какая|какой|какие|зачем|почему|сколько|кто|где|когда|куда|потом|вы|вас|вам|ваш|есть|дам|буду|хочу|уже)(?= |$)/;
const fix = (list, w) => known(list, w) ?? (/^(?:ооо|ип|ао|пао|зао)$/.test(w) ? w.toUpperCase() : cap(w));

function nameFrom(t) {
  if (REFUSE.test(t)) return null;
  const w = t.split(' ').filter(x => x && !FILLER.has(x) && !WHEN.test(x));
  const at = w.findIndex(x => known(NAMES, x));
  if (at > 0 && w.length > 3) return known(NAMES, w[at]);
  return w.length && w.length <= 3 && w.every(x => /^[а-яa-z-]{2,}$/.test(x)) ? w.map(x => fix(NAMES, x)).join(' ') : null;
}
// Известный город ищем в любом месте фразы, неизвестный берём до первого слова о сроке или адресе.
function cityFrom(t, guess) {
  const w = t.split(' ').filter(Boolean);
  for (const n of [2, 1]) for (let i = 0; i + n <= w.length; i++) {
    const part = w.slice(i, i + n);
    const c = part.some(x => FILLER.has(x) || WHEN.test(x)) ? null : cityOf(part.join(' '));
    if (c) return c;
  }
  if (!guess || REFUSE.test(t)) return null;
  const rest = w.slice(Math.max(0, w.findIndex(x => !FILLER.has(x) && !WHEN.test(x))));
  const stop = rest.findIndex(x => FILLER.has(x) || WHEN.test(x) || /^(?:улиц|ул$|дом$|район|област|утром|днем|вечером|\d)/.test(x));
  const v = (stop < 0 ? rest : rest.slice(0, stop)).slice(0, 2).join(' ');
  return /[а-я]{3}/.test(v) ? cap(clean(v)) : null;
}
export function validPhone(v) {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 10) d = `7${d}`;
  if (d.length === 11 && /^[78]/.test(d)) return `+7${d.slice(1)}`;
  return null;
}
const validMeters = v => (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 100000 ? Number(v) : null);
const clean = (v, max = 60) => String(v ?? '').replace(/[^\p{L}\p{N}\s,.-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

const CORES = { двух: 2, трех: 3, четырех: 4, пяти: 5 };
export function parse(text, step) {
  let t = normalize(text).replace(/(двух|трех|четырех|пяти)жильн\S*(?: на)?/g, (_, n) => `${CORES[n]} на`).replace(/(\d) жил\S*(?: по| на)? (?=\d)/g, '$1 на ')
    .replace(/(\d+)(?: метр\S*)? (?:и еще|плюс) (\d+)(?= метр|$)/, (_, a, b) => String(Number(a) + Number(b)));
  // «сто метров и ещё НЮМ три на полтора»: вторую позицию не путаем с первой
  const more = t.match(/^(.*?)(?:^| )(?:и еще|еще|добавь\S*|плюс|также)(?: |$)(.*)$/);
  const extra = more && (MARKS.some(([re]) => re.test(more[2])) || /\d\s*(?:х|x|на|по)\s*\d/.test(more[2])) ? more : null;
  if (extra && (extra[1].match(/\d/) || step === 'confirm')) t = extra[1];
  const fits = f => (!f.at || f.at.includes(step)) && f.re.test(t);
  const faq = FAQ.find(f => !f.soft && fits(f)) ?? FAQ.find(fits);
  const r = { intent: COMMANDS.find(([, re]) => re.test(t))?.[0] ?? null, faq: faq?.id ?? null, yes: YES.test(t) || t === 'все', no: NO.test(t) };
  if (extra && t === extra[1]) r.several = true;
  if (['delivery', 'name', 'phone'].includes(step) && r.faq === 'difference' && !MARKS.some(([re]) => re.test(t))) r.faq = 'why';
  if (r.faq === 'nomark') return r;
  if (/сколько (?:всего |там )?(?:получ|выш|выход|стоит|будет(?: |$)|итого)|итого|какая сумма|общая сумма/.test(t) && r.faq !== 'delivery') r.sum = true;
  if (/(?:есть|остал\S*|метров) (?:\S+ )?на складе|в наличии|какой остаток/.test(t)) r.stock = true;
  if (r.faq === 'advice' && ['delivery', 'name', 'phone'].includes(step) && /не знаю/.test(t)) r.faq = null; // это ответ про город или имя, а не про кабель
  const mark = MARKS.find(([re]) => re.test(t));
  if (mark) r.mark = mark[1];
  const when = t.split(' ').filter(w => WHEN.test(w));
  if (when.length) r.when = when.join(' ');
  const tel = phoneFrom(t);
  r.phone = tel?.phone ?? null;
  if (tel) { t = t.replace(tel.run, ' ').replace(/\s+/g, ' ').trim(); }
  t = t.replace(/сип[\s-]*4(?! ?[хx*на])/, 'сип');

  if ((t.match(/(?<![\d.])\d{1,3}\s*(?:х|x|\*|на|по)\s*\d/g) ?? []).length > 1) r.several = true;
  const size = t.match(/(?<![\d.])(\d{1,3})\s*(?:х|x|\*|на|по)\s*(\d+(?:\.\d+)?)/)
    ?? (step === 'size' || mark ? t.match(/(?:^| )([2-5]) (1\.5|2\.5|4|6|10|16|25)(?= |$)/) : null);
  if (size) { r.size = `${size[1]}х${size[2].replace('.', ',')}`; t = t.replace(size[0], ' '); }

  const km = t.match(/(?<!за )(?:(\d+(?:\.\d+)?)\s*)?(пол\s?)?(?:км|километр[а-я]*)(?![а-я]| от)/), m = t.match(/(\d+)\s*(?:м(?![а-я])|метр)/);
  const coil = t.match(/(?:(\d+) )?бухт/);
  if (km) r.meters = validMeters(Math.round((km[1] ?? (km[2] ? 0.5 : 1)) * 1000));
  else if (m) r.meters = validMeters(m[1]);
  else if (coil && r.faq !== 'coil' && !/вес/.test(t)) r.meters = validMeters((coil[1] ?? 1) * 100);
  else if (step === 'meters' && !/км|километр/.test(t)) r.meters = validMeters(t.match(/(?:^| )(\d+)(?= |$)(?! руб)/)?.[1]);

  if (step === 'size' && !r.size) {
    const sec = t.match(/(?:^| )(1\.5|2\.5|4|6|10|16)(?= |$)/)?.[1], cores = t.match(/(?:^| )([2-5])(?: жил\S*)?$/)?.[1];
    if (sec) r.section = sec.replace('.', ',');
    if (cores) r.cores = cores;
    if (/сам\S+ (?:толст|больш)/.test(t)) r.edge = -1; else if (/сам\S+ (?:тонк|маленьк)/.test(t)) r.edge = 0;
  }

  const area = t.match(/([а-я-]+(?:ская|ский|ской)) (область|области|край|республика)/);
  if (/самовывоз|сам[иа]? (?:\S+ )?(?:забер|прие|подъед|вывез)|заберу|заберем|приедем сами|подъедем/.test(t)) r.delivery = 'самовывоз';
  else {
    const c = t.match(/(?:достав\S*|прив[её]з\S*|везти|отправ\S*) (?:[а-я-]+ ){0,2}?(?:в|во|до) (.+)/);
    const city = c ? cityFrom(c[1], true) : step === 'confirm' && !/(?:^| )(?:имя|я)(?: |$)/.test(t) ? cityFrom(t, false) : step === 'delivery' && !r.intent && !size && !r.meters ? cityFrom(t, !r.phone && (!r.faq || r.faq === 'urgent')) : null;
    if (area && (c || step === 'delivery')) r.delivery = `${cap(area[1].replace(/ской$/, 'ская'))} ${area[2].replace('области', 'область')}`;
    else if (city) r.delivery = city;
    else if (step === 'delivery' && /достав|привез|объект|дач|стройк|домой|улиц|транспортн|сдэк/.test(t)) r.where = true;
  }
  const n = t.match(/(?:меня зовут|мое имя) ([а-я-]+)/);
  if (n && !FILLER.has(n[1]) && !REFUSE.test(n[1])) r.name = fix(NAMES, n[1]);
  else if (step === 'confirm' && /(?:^| )(?:имя|я)(?: |$)/.test(t)) { const w = t.split(' ').find(x => known(NAMES, x)); if (w) r.name = fix(NAMES, w); }
  else if (step === 'name' && !r.intent && !r.faq) { const name = nameFrom(t); if (name) r.name = name; }
  return r;
}

// ---------- Диалог ----------
export function newSession(id) {
  return { id, step: 'mark', order: {}, turns: 0, handoff: false, done: false, lastText: '', at: Date.now() };
}
const money = n => `${n.toLocaleString('ru-RU')} ${plural(n, 'рубль', 'рубля', 'рублей')}`;
const metres = n => `${n.toLocaleString('ru-RU')} ${plural(n, 'метр', 'метра', 'метров')}`;
const list = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} и ${a.at(-1)}`);

const sizesOf = mark => {
  const a = Object.keys(CATALOG[mark].sizes);
  return a.length > 4 ? `${a.slice(0, 3).join(', ')} и другие, самое толстое ${a.at(-1)}` : list(a);
};

export function quote(o) {
  const item = CATALOG[o.mark]?.sizes[o.size];
  if (!item || !o.meters) return null;
  return { price: item.price, total: item.price * o.meters, stock: item.stock, enough: o.meters <= item.stock };
}
function nextStep(s) {
  const o = s.order;
  if (s.handoff) return o.phone ? 'done' : 'phone';
  return ['mark', 'size', 'meters', 'delivery', 'name', 'phone'].find(k => !o[k]) ?? 'confirm';
}
// Фраза: что показать и из каких записанных кусочков её произнести.
const T = (text, ...speech) => ({ text, speech: speech.length ? speech.flat() : [text] });

const ASK_MARK = 'Какая марка вас интересует, или расскажите, для чего нужен кабель?';
const askSize = mark => `Какое сечение? ${mark} есть ${sizesOf(mark)}.`;
const askMeters = (mark, size) => `${mark} ${size} стоит ${money(CATALOG[mark].sizes[size].price)} за метр. Сколько метров вам нужно?`;
const each = price => `по ${money(price)} за метр, получается`;
const shortage = stock => `На складе сейчас ${metres(stock)}, остальное менеджер уточнит под заказ.`;
const review = (mark, size) => `Проверяю заявку: ${mark} ${size}.`;
const nice = name => `Очень приятно, ${name}!`;
const toCity = city => `Доставка в город ${city}.`;
const ASK_DELIVERY = 'Привезти в ваш город или заберёте сами?', ASK_NAME = 'Как к вам обращаться?';
const ASK_PHONE = 'Назовите номер телефона для связи.', ASK_CALLBACK = 'Назовите номер телефона, и менеджер вам перезвонит.';
const DONE = 'Заявка уже собрана. Если нужен ещё один заказ, скажите: новый заказ.';

// После ответа на вопрос напоминаем коротко, без повтора всей реплики.
const SHORT = { size: 'Какое сечение вам нужно?', meters: 'Сколько метров вам нужно?', confirm: 'По заявке всё верно?' };

function ask(s) {
  const o = s.order;
  switch (s.step) {
    case 'mark': return T(ASK_MARK);
    case 'size': return T(askSize(o.mark));
    case 'meters': return T(askMeters(o.mark, o.size));
    case 'delivery': return T(ASK_DELIVERY);
    case 'name': return T(ASK_NAME);
    case 'phone': return T(s.handoff ? ASK_CALLBACK : ASK_PHONE);
    case 'confirm': {
      const q = quote(o), pick = o.delivery === 'самовывоз', city = cityOf(o.delivery);
      const where = pick ? 'Самовывоз.' : / (?:область|край|республика)$/.test(o.delivery) ? `Доставка, ${o.delivery}.` : `Доставка в город ${o.delivery}.`;
      return T(`${review(o.mark, o.size)} ${metres(o.meters)}, на ${money(q.total)}. ${where} Телефон ${o.phone}. Всё верно?`,
        review(o.mark, o.size), sayMeters(o.meters), 'на сумму', sayRubles(q.total),
        pick ? 'Самовывоз.' : city ? toCity(city) : 'Доставка в ваш город.', 'Телефон', sayPhone(o.phone), 'Всё верно?');
    }
    default: return T(DONE);
  }
}
const MSG = {
  noSize: 'Такого сечения сейчас нет.', operator: 'Хорошо, передам вас менеджеру.', fix: 'Что исправить? Назовите, например, другое количество метров, сечение или телефон.',
  yesno: 'Скажите «да», если всё верно, или назовите, что поменять.', stock: 'На складе есть.', gotSize: 'Сечение запомнила.',
  badPhone: 'Номер не разобрала, нужны десять цифр.', lost: 'Не совсем поняла вас.', bye: 'Поняла вас, не буду отвлекать. Всего доброго!',
  end: 'Спасибо за обращение. Всего доброго!', several: 'Услышала несколько позиций. Оформлю первую, остальные запишу менеджеру в комментарий.',
  done: 'Спасибо! Заявка собрана. Менеджер подтвердит наличие и доставку до оплаты. Всего доброго!',
  handoff: 'Номер записала. В рабочей версии менеджер сразу получит заявку и перезвонит. Всего доброго!',
  where: 'В какой город привезти?', cores: 'Сколько жил нужно?', silence: 'Алло, вы меня слышите?',
  stuck: 'Простите, никак не пойму. Скажите по-другому или просто скажите «менеджер», и я передам вас человеку.',
  greet: 'Здравствуйте! Меня зовут Алина, я голосовой помощник склада кабеля. Подскажите, какой кабель вам нужен?',
};
// llm: уже полученная от нейросети подсказка (или null). Каждое поле проверяется заново.
export function turn(s, text, llm = null) {
  s.turns++; s.at = Date.now();
  const norm = normalize(text);
  if (s.done) {
    if (/нов(?:ый|ую) за|еще (?:один )?заказ/.test(norm)) {
      Object.assign(s, { ...newSession(s.id), turns: s.turns });
      return say(s, ask(s));
    }
    return say(s, YES.test(norm) || /спасибо/.test(norm) ? T(MSG.end) : ask(s));
  }
  const p = parse(text, s.step), o = s.order, notes = [];
  if (llm) {
    p.mark ??= Object.hasOwn(CATALOG, llm.mark ?? '') ? llm.mark : undefined;
    if (!p.size && /^[2-5]\s*[хx]\s*\d+([.,]\d+)?$/i.test(llm.size ?? '')) p.size = llm.size.toLowerCase().replace('x', 'х').replace('.', ',').replace(/\s/g, '');
    p.meters ??= validMeters(llm.meters);
    p.phone ??= validPhone(llm.phone);
    if (llm.delivery) p.delivery = clean(llm.delivery);
    if (llm.name) p.name = clean(llm.name);
    p.intent ??= COMMANDS.some(([k]) => k === llm.intent) ? llm.intent : null;
    p.faq ??= Object.hasOwn(faqById, llm.faq ?? '') ? llm.faq : null;
  }

  if (p.intent === 'repeat') return say(s, s.last ?? ask(s));
  if (p.intent === 'bye') { s.done = true; s.step = 'done'; s.order = {}; return say(s, T(MSG.bye)); } // отменённый заказ никуда не уходит

  if (p.faq === 'difference') delete p.mark;
  if (p.delivery) p.delivery = cityOf(p.delivery) ?? p.delivery;
  const before = JSON.stringify(o);
  const noSize = size => { notes.push(T(`${o.mark} ${size}? ${MSG.noSize}`, MSG.noSize)); asked = size; };
  let asked = null;
  if (p.mark && p.mark !== o.mark) { o.mark = p.mark; if (!CATALOG[o.mark].sizes[p.size ?? o.size]) delete o.size; }
  if (o.mark && !p.size && (p.section || p.edge !== undefined || (p.cores && s.section))) {
    const all = Object.keys(CATALOG[o.mark].sizes), sec = p.cores && s.section ? s.section : p.section;
    const fit = p.edge !== undefined ? [all.at(p.edge)] : all.filter(x => x.endsWith(`х${sec}`) && (!(p.cores && s.section) || x.startsWith(p.cores)));
    delete s.section;
    if (fit.length === 1) p.size = fit[0];
    else if (fit.length > 1) { s.section = sec; return say(s, T(MSG.cores)); }
  }
  if (p.size) {
    if (!o.mark) s.pendingSize = p.size;
    else if (CATALOG[o.mark].sizes[p.size]) o.size = p.size;
    else noSize(p.size);
  }
  if (o.mark && s.pendingSize) {
    if (!CATALOG[o.mark].sizes[s.pendingSize]) noSize(s.pendingSize);
    else o.size ??= s.pendingSize;
    delete s.pendingSize;
  }
  for (const k of ['meters', 'delivery', 'name', 'phone']) if (p[k]) o[k] = p[k];
  const changed = JSON.stringify(o) !== before;

  if (p.mark && s.handoff && p.intent !== 'operator') s.handoff = false; // передумал и выбрал марку из каталога
  if (p.faq === 'nomark' && !o.mark) s.handoff = true;
  if (p.intent === 'operator') { s.handoff = true; notes.push(T(MSG.operator)); }
  else if (p.faq && !(p.faq === 'price' && o.size) && !(faqById[p.faq].soft && changed)) notes.push(T(faqById[p.faq].text));
  if (p.name && s.step === 'name') { const n = known(NAMES, p.name.split(' ')[0]); notes.push(T(nice(p.name), n ? nice(n) : 'Очень приятно!')); }

  // Обещанное клиенту должно попасть в заявку, иначе это обман.
  const comment = c => { if (!o.comment?.includes(c)) o.comment = [o.comment, c].filter(Boolean).join('; '); };
  if (p.faq === 'discount') comment('Просит скидку');
  if (p.faq === 'offer') comment('Просит прислать прайс или коммерческое предложение');
  if (asked) comment(`Спрашивал сечение ${asked}`);
  if (p.faq === 'nomark') comment(`Нужна другая марка: ${clean(text.slice(0, 100), 100)}`);
  if (p.where && /сдэк|транспортн/.test(norm)) comment('Доставка транспортной компанией');
  if (p.when) comment(`Пожелание по сроку: ${p.when}`);
  if (p.several) { comment(`Несколько позиций, фраза клиента: ${clean(text.slice(0, 200), 200)}`); notes.push(T(MSG.several)); }

  if (p.where && !changed && !notes.length) return say(s, T(MSG.where));
  if (p.sum && !changed && !notes.length && ['meters', 'confirm'].includes(s.step)) return say(s, ask(s));
  if (p.stock && !changed && o.size) notes.push(T(shortage(CATALOG[o.mark].sizes[o.size].stock)));

  if (s.step === 'confirm' && !changed && !p.intent && !p.several && !p.stock && (!p.faq || (p.yes && (faqById[p.faq].soft || p.faq === 'urgent')))) {
    if (p.no) return say(s, T(MSG.fix));
    if (p.yes) return finish(s);
    return say(s, T(MSG.yesno));
  }

  const q = quote(o);
  if (q && (p.meters || p.size || p.mark) && changed) {
    notes.push(T(`${o.mark} ${o.size}, ${metres(o.meters)} ${each(q.price)} ${money(q.total)}.`, sayMeters(o.meters), each(q.price), sayRubles(q.total)));
    notes.push(T(q.enough ? MSG.stock : shortage(q.stock)));
  }
  const prev = s.step;
  s.step = nextStep(s);
  if (s.step === 'done') return finish(s);
  if (faqById[p.faq]?.pause && !changed && !p.intent) return say(s, ...notes); // клиент взял паузу, вопрос не повторяем
  if (!notes.length && !changed) {
    notes.push(T(s.pendingSize ? MSG.gotSize : prev === 'phone' && /\d/.test(norm) ? MSG.badPhone : s.lost ? MSG.stuck : MSG.lost));
    s.lost = true;
  } else s.lost = false;
  return say(s, ...notes, !changed && notes.length && prev === s.step && SHORT[s.step] ? T(SHORT[s.step]) : ask(s));
}
function finish(s) {
  s.done = true; s.step = 'done';
  return say(s, T(s.handoff ? MSG.handoff : MSG.done));
}
export const greet = s => say(s, T(MSG.greet));

function say(s, ...parts) {
  s.last = { text: parts.map(p => p.text).join(' '), speech: parts.flatMap(p => p.speech) };
  s.lastText = s.last.text;
  return { text: s.last.text, speech: s.last.speech.map(speakable), step: s.step, done: s.done, order: { ...s.order }, quote: quote(s.order), handoff: s.handoff };
}
// Все фразы, кроме чисел: по этому списку tools/voice.sh записывает голос.
export function phraseClips() {
  const out = [...Object.values(MSG), ...Object.values(SHORT), ...FAQ.map(f => f.text), ASK_MARK, ASK_DELIVERY, ASK_NAME, ASK_PHONE, ASK_CALLBACK, DONE,
    'на сумму', 'Самовывоз.', 'Доставка в ваш город.', 'Телефон', 'Всё верно?', 'Очень приятно!', ...NAMES.map(nice), ...CITIES.map(toCity)];
  for (const [mark, { sizes }] of Object.entries(CATALOG)) {
    out.push(askSize(mark));
    for (const [size, { price, stock }] of Object.entries(sizes)) out.push(askMeters(mark, size), each(price), shortage(stock), review(mark, size));
  }
  return [...new Set(out.map(speakable))];
}
// Понадобится ли нейросеть: быстрый разбор ничего не нашёл.
export function unclear(s, text) {
  const p = parse(text, s.step);
  if (s.step === 'confirm' && (p.yes || p.no)) return false;
  return !['intent', 'faq', 'mark', 'size', 'meters', 'delivery', 'name', 'phone'].some(k => p[k]);
}
export function lead(s) {
  const q = quote(s.order);
  return { source: 'voice-demo', type: s.handoff ? 'callback' : 'order', ...s.order, price_per_meter: q?.price ?? null, total_rub: q?.total ?? null };
}
