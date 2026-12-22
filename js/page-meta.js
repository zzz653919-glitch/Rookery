// What search engines and link previews read for each page: title, description, the page's own address
// (canonical) and the same page in the other languages (hreflang). Written in all three languages here, not through
// the translation dictionaries, because these texts are chosen for search words people type in each language.
import { getLang, LANG_IDS } from './i18n/core.js';
import { pageUrl, atRoot } from './url.js';

const TEXT = {
  uz: {
    home: ["Mateo — shaxmat o'ynash onlayn va o'rganish, bepul", "Bepul shaxmat o'ynash onlayn: do'stlar bilan o'ynang, kompyuterga qarshi bellashing. Bolalar va boshlovchilar uchun shaxmat darslari va masalalar."],
    play: ["Shaxmat o'ynash onlayn — do'st, kompyuter va reyting", "Shaxmat o'ynash onlayn va bepul: do'stingiz bilan kod orqali o'ynang, reytingli o'yinlarda raqib toping yoki Stockfish kompyuteriga qarshi mashq qiling."],
    computer: ['Kompyuterga qarshi shaxmat (Stockfish)', "Stockfish kompyuteriga qarshi istalgan darajada shaxmat o'ynang — internet bo'lmasa ham ishlaydi."],
    local: ['Bitta qurilmada ikki kishilik shaxmat', "Bitta telefon yoki kompyuterda do'stingiz bilan navbatma-navbat shaxmat o'ynang."],
    online: ["Shaxmat o'ynash onlayn — reytingli o'yinlar va do'st bilan", "Bullet, blits, rapid va klassik o'yinlarda raqib toping yoki do'stingizni kod bilan taklif qiling."],
    watch: ["Jonli shaxmat o'yinlarini tomosha qilish", "Mateo'dagi jonli o'yinlarni kuzatib boring."],
    world: ["Shaxmat olami — turnirlar, o'yinchilar, natijalar", "Jahon shaxmati: jonli turnirlar, FIDE o'yinchilari, partiyalar va natijalar."],
    news: ['Shaxmat yangiliklari', "Shaxmat olamidagi so'nggi yangiliklar."],
    tournaments: ['Onlayn shaxmat turnirlari', "Mateo turnirlarida qatnashing va boshqa o'yinchilar bilan bellashing."],
    leaderboard: ["Shaxmat reytingi — eng kuchli o'yinchilar", "Mateo o'yinchilarining umumiy, bullet, blits, rapid va klassik reytinglari, eng faol va eng ko'p o'sgan o'yinchilar."],
    library: ["O'yinlar kutubxonasi", "Barcha o'yinlaringiz: qayta ko'rish, izohlar, PGN."],
    openings: ['Shaxmat debyutlari', "Mashhur shaxmat debyutlarini o'rganing: asosiy yurishlar va g'oyalar."],
    endgames: ['Shaxmat endshpillari — mashq', 'Muhim endshpil pozitsiyalarini kompyuterga qarshi mashq qiling.'],
    analysis: ['Shaxmat tahlil taxtasi', "Pozitsiyalarni kompyuter bilan tahlil qiling va o'yinni PGN fayl qilib saqlang."],
    learn: ["Bolalar uchun shaxmat va boshlovchilar uchun darslar", "Bolalar uchun shaxmat va kattalar uchun interaktiv darslar: taxta va figuralardan tortib taktika, strategiya va endshpilgacha. Oddiy tilda, bosqichma-bosqich."],
    download: ["Mateo ilovasini o'rnatish — telefon, planshet va kompyuter", "Mateo shaxmat platformasini telefon, planshet yoki kompyuteringizga o'rnating. Bitta akkaunt barcha qurilmalarda ishlaydi."],
    puzzles: ['Shaxmat masalalari — taktika mashqlari', "Har kuni shaxmat masalalarini yeching: mot, vilka, bog'lash va boshqa taktik usullar."],
    lesson: 'shaxmat darsi',
  },
  ru: {
    home: ['Mateo — шахматы онлайн бесплатно: играйте и учитесь', 'Шахматы онлайн бесплатно: играйте с друзьями и против компьютера, учитесь на уроках и задачах. Уроки шахмат для детей и начинающих.'],
    play: ['Шахматы онлайн бесплатно — с другом, компьютером и на рейтинг', 'Играть в шахматы онлайн бесплатно: с другом по коду, с соперниками в рейтинговых партиях или против компьютера Stockfish.'],
    computer: ['Шахматы против компьютера (Stockfish)', 'Играйте в шахматы против Stockfish на любом уровне — работает даже без интернета.'],
    local: ['Шахматы вдвоём на одном устройстве', 'Играйте с другом по очереди на одном телефоне или компьютере.'],
    online: ['Шахматы онлайн бесплатно — рейтинговые партии и игра с другом', 'Находите соперника в пуле, блице, рапиде и классике или пригласите друга по коду.'],
    watch: ['Смотреть шахматные партии онлайн', 'Следите за живыми партиями на Mateo.'],
    world: ['Мир шахмат — турниры, игроки, результаты', 'Мировые шахматы: турниры в прямом эфире, игроки FIDE, партии и результаты.'],
    news: ['Шахматные новости', 'Последние новости из мира шахмат.'],
    tournaments: ['Онлайн шахматные турниры', 'Участвуйте в турнирах Mateo и соревнуйтесь с другими игроками.'],
    leaderboard: ['Рейтинг шахматистов — лучшие игроки', 'Общий рейтинг игроков Mateo, пуля, блиц, рапид и классика, самые активные и самые растущие игроки.'],
    library: ['Библиотека партий', 'Все ваши партии: просмотр, заметки, PGN.'],
    openings: ['Шахматные дебюты', 'Изучайте популярные шахматные дебюты: основные ходы и идеи.'],
    endgames: ['Шахматные эндшпили — тренировка', 'Тренируйте важные эндшпильные позиции против компьютера.'],
    analysis: ['Доска для анализа шахматных партий', 'Анализируйте позиции с компьютером и сохраняйте партию в PGN.'],
    learn: ['Уроки шахмат для детей и начинающих', 'Интерактивные уроки шахмат для детей и взрослых: от доски и фигур до тактики, стратегии и эндшпиля. Бесплатно.'],
    download: ['Установить Mateo — телефон, планшет и компьютер', 'Установите шахматную платформу Mateo на телефон, планшет или компьютер. Один аккаунт работает на всех устройствах.'],
    puzzles: ['Шахматные задачи — тактика', 'Решайте шахматные задачи каждый день: мат, вилка, связка и другие тактические приёмы.'],
    lesson: 'урок шахмат',
  },
  en: {
    home: ['Mateo — play, learn and improve at chess', 'Free online chess: play friends and the computer, learn with lessons and puzzles. In English, Uzbek and Russian.'],
    play: ['Play chess online — friends, computer and rated games', 'Play a friend with a join code, find opponents in rated games or practise against Stockfish.'],
    computer: ['Play chess against the computer (Stockfish)', 'Play Stockfish at any strength — works even without internet.'],
    local: ['Two-player chess on one device', 'Take turns with a friend on one phone or computer.'],
    online: ['Online chess — rated games and games with friends', 'Find an opponent in bullet, blitz, rapid and classical, or invite a friend with a code.'],
    watch: ['Watch live chess games', 'Follow live games on Mateo.'],
    world: ['Chess world — tournaments, players, results', 'World chess: live tournaments, FIDE players, games and results.'],
    news: ['Chess news', 'The latest news from the chess world.'],
    tournaments: ['Online chess tournaments', 'Join Mateo tournaments and compete with other players.'],
    leaderboard: ['Chess leaderboard — top players', 'Overall, bullet, blitz, rapid and classical ratings of Mateo players, plus the most active and most improved players.'],
    library: ['Game Library', 'All your games: replay, notes, PGN.'],
    openings: ['Chess openings', 'Learn popular chess openings: main lines and ideas.'],
    endgames: ['Chess endgame training', 'Practise key endgame positions against the computer.'],
    analysis: ['Chess analysis board', 'Analyse positions with the computer and save the game as PGN.'],
    learn: ['Chess lessons — from beginner to master', 'Interactive chess lessons: from the board and pieces to tactics, strategy and endgames.'],
    download: ['Install Mateo — phone, tablet and computer', 'Install the Mateo chess platform on your phone, tablet or computer. One account works on all your devices.'],
    puzzles: ['Chess puzzles — tactics training', 'Solve chess puzzles every day: mates, forks, pins and more tactics.'],
    lesson: 'chess lesson',
  },
};
// Personal pages and single games are not shown in search results.
const PRIVATE = new Set(['game', 'friends', 'profile', 'progress', 'settings', 'welcome', 'test', 'library']);
const LOCALE = { uz: 'uz_UZ', ru: 'ru_RU', en: 'en_US' };

const texts = () => TEXT[getLang()] || TEXT.en;
const head = document.head;
function meta(attr, key, value) {
  let el = head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); head.appendChild(el); }
  el.setAttribute('content', value);
}
function link(rel, href, hreflang) {
  const sel = hreflang ? `link[rel="${rel}"][hreflang="${hreflang}"]` : `link[rel="${rel}"]:not([hreflang])`;
  let el = head.querySelector(sel);
  if (!el) { el = document.createElement('link'); el.rel = rel; if (hreflang) el.hreflang = hreflang; head.appendChild(el); }
  el.href = href;
}

function setTitle(title) {
  document.title = title;
  meta('property', 'og:title', title); meta('name', 'twitter:title', title);
}
function setDescription(text) {
  meta('name', 'description', text); meta('property', 'og:description', text); meta('name', 'twitter:description', text);
}

// Called by the router before a page is drawn. `path` is the page without the language ("/learn/b-board?x=1").
export function routeMeta(name, path, navTitle) {
  const tx = texts(), key = name === 'lesson' ? 'learn' : name, own = Array.isArray(tx[key]) ? tx[key] : null;
  const origin = location.origin, clean = path.split('?')[0] || '/';
  const home = clean === '/' || clean === '/home';
  if (home) { setTitle(tx.home[0]); setDescription(tx.home[1]); }
  else if (own) { setTitle(`${own[0]} · Mateo`); setDescription(own[1]); }
  else { setTitle(navTitle ? `${navTitle} · Mateo` : tx.home[0]); setDescription(tx.home[1]); }
  meta('name', 'robots', PRIVATE.has(name) && !home ? 'noindex, follow' : 'index, follow');
  const canonical = home && atRoot() ? origin + '/' : origin + pageUrl(clean);
  link('canonical', canonical); meta('property', 'og:url', canonical);
  for (const id of LANG_IDS) link('alternate', origin + pageUrl(clean, id), id);
  link('alternate', home ? origin + '/' : origin + pageUrl(clean, 'uz'), 'x-default');
  meta('property', 'og:locale', LOCALE[getLang()] || 'en_US');
}

// A page with its own subject (a lesson) replaces the section's title and description.
export function pageMeta({ title, description, kind }) {
  if (title) setTitle(`${title}${kind && texts()[kind] ? ' — ' + texts()[kind] : ''} · Mateo`);
  if (description) setDescription(String(description).replace(/<[^>]*>/g, '').trim());
}
