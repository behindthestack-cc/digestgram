import { describe, expect, it } from 'vitest';
import { daysIn, readPhrase, speaksOfAnotherYear } from '../src/server/days/words.js';

/** Twelve names each, January or Farvardin first, separated by `;`; an empty one isn't read. */
const GREGORIAN: [language: string, names: string][] = [
  ['English', 'January;February;March;April;May;June;July;August;September;October;November;December'],
  ['Russian', 'января;февраля;марта;апреля;мая;июня;июля;августа;сентября;октября;ноября;декабря'],
  ['Ukrainian', 'січня;лютого;березня;квітня;травня;червня;липня;серпня;вересня;жовтня;листопада;грудня'],
  ['Persian', 'ژانویه;فوریه;مارس;آوریل;مه ماه;ژوئن;ژوئیه;اوت;سپتامبر;اکتبر;نوامبر;دسامبر'],
  ['Arabic', 'يناير;فبراير;مارس;أبريل;مايو;يونيو;يوليو;أغسطس;سبتمبر;أكتوبر;نوفمبر;ديسمبر'],
  ['Arabic of the Levant', 'كانون الثاني;شباط;آذار;نيسان;أيار;حزيران;تموز;;أيلول;تشرين الأول;تشرين الثاني;كانون الأول'],
  ['Spanish', 'enero;febrero;marzo;abril;mayo;junio;julio;agosto;septiembre;octubre;noviembre;diciembre'],
  ['German', 'Januar;Februar;März;April;Mai;Juni;Juli;August;September;Oktober;November;Dezember'],
  ['French', 'janvier;février;mars;avril;mai;juin;juillet;août;septembre;octobre;novembre;décembre'],
  ['Italian', 'gennaio;febbraio;marzo;aprile;maggio;giugno;luglio;agosto;settembre;ottobre;novembre;dicembre'],
  ['Portuguese', 'janeiro;fevereiro;março;abril;maio;junho;julho;agosto;setembro;outubro;novembro;dezembro'],
  ['Polish', 'stycznia;lutego;marca;kwietnia;maja;czerwca;lipca;sierpnia;września;października;listopada;grudnia'],
  ['Dutch', 'januari;februari;maart;april;mei;juni;juli;augustus;september;oktober;november;december'],
  ['Turkish', 'Ocak;Şubat;Mart;Nisan;Mayıs;Haziran;Temmuz;Ağustos;Eylül;Ekim;Kasım;Aralık'],
];

const IRANIAN: [language: string, names: string][] = [
  ['Persian', 'فروردین;اردیبهشت;خرداد;تیر;مرداد;شهریور;مهر;آبان;آذر;دی;بهمن;اسفند'],
  ['Persian with “month”', 'فروردین‌ماه;اردیبهشت ماه;خرداد‌ماه;تیر ماه;امرداد;شهریورماه;مهرماه;آبان ماه;آذرماه;دی‌ماه;بهمن ماه;اسپند'],
  ['Latin letters', 'Farvardin;Ordibehesht;Khordad;Tir;Mordad;Shahrivar;Mehr;Aban;Azar;Dey;Bahman;Esfand'],
];

describe.each([
  ['gregorian', GREGORIAN],
  ['iranian', IRANIAN],
] as const)('%s months', (calendar, languages) => {
  it.each(languages)('are read in %s', (_, names) => {
    names.split(';').forEach((name, i) => {
      if (!name) return;
      expect(daysIn(`x 7 ${name} y`).map((d) => d.readings), name).toEqual([[{ calendar, month: i + 1, day: 7 }]]);
      expect(readPhrase(`۷ ${name}`)?.said[0]?.readings, name).toEqual([{ calendar, month: i + 1, day: 7 }]);
    });
  });
});

describe('weekdays', () => {
  it.each([
    'Sunday;Monday;Tuesday;Wednesday;Thursday;Friday;Saturday',
    'یکشنبه;دوشنبه;سه‌شنبه;چهارشنبه;پنج‌شنبه;جمعه;شنبه',
    'یک شنبه;دو شنبه;سه شنبه;چهار شنبه;پنجشنبه;جمعه;شنبه',
    'الأحد;الاثنين;الثلاثاء;الأربعاء;الخميس;الجمعة;السبت',
    'воскресенье;понедельник;вторник;среду;четверг;пятницу;субботу',
    'неділя;понеділок;вівторок;середу;четвер;п’ятницю;суботу',
    'domingo;lunes;martes;miércoles;jueves;viernes;sábado',
    'Sonntag;Montag;Dienstag;Mittwoch;Donnerstag;Freitag;Samstag',
    'dimanche;lundi;mardi;mercredi;jeudi;vendredi;samedi',
    'domenica;lunedì;martedì;mercoledì;giovedì;venerdì;sabato',
    'domingo;segunda-feira;terça-feira;quarta-feira;quinta-feira;sexta-feira;sábado',
    'niedziela;poniedziałek;wtorek;środa;czwartek;piątek;sobota',
    'zondag;maandag;dinsdag;woensdag;donderdag;vrijdag;zaterdag',
    'Pazar;Pazartesi;Salı;Çarşamba;Perşembe;Cuma;Cumartesi',
  ])('%s', (names) => {
    expect(names.split(';').map((name) => readPhrase(name)?.weekday)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});

describe('what a phrase says', () => {
  it.each(['5 January 26', 'until 5 January', '5 January and more', 'پس از ۵ دی', '5 и 6 января', 'شب جمعه', 'ليلة الجمعة', 'Friday or Saturday', '12'])(
    'is not read: %s',
    (phrase) => expect(readPhrase(phrase)).toBeNull(),
  );

  it('keeps the year and the weekday', () => {
    expect(readPhrase('پنجشنبه ۴ دی ۱۴۰۵')).toMatchObject({ weekday: 4, said: [{ year: 1405 }] });
    expect(readPhrase('on Friday, the 25th of December, 2026')).toMatchObject({ weekday: 5, said: [{ year: 2026 }] });
  });
});

describe('words for another year', () => {
  it.each([
    ['English', 'three years ago', 'the year in review'],
    ['Persian', 'چهار سال پیش', 'سال جاری'],
    ['Arabic', 'قبل ثلاث سنوات', 'هذا العام'],
    ['Russian', 'в прошлом году', 'в этом году'],
    ['Ukrainian', 'минулого року', 'цього року'],
    ['Spanish', 'hace tres años', 'un preso de 40 años'],
    ['German', 'vor drei Jahren', 'in diesem Jahr'],
    ['French', 'il y a trois ans', 'un homme de 40 ans'],
    ['Italian', 'tre anni fa', 'un uomo di 40 anni'],
    ['Portuguese', 'há três anos', 'um homem de 40 anos'],
    ['Polish', 'w zeszłym roku', 'w tym roku'],
    ['Dutch', 'drie jaar geleden', 'dit jaar'],
    ['Turkish', 'geçen yıl', 'bu yıl'],
  ])('are known in %s', (_, other, same) => {
    expect(speaksOfAnotherYear(`x ${other}, y`, [])).toBe(true);
    expect(speaksOfAnotherYear(`x ${same}, y`, [])).toBe(false);
  });
});

describe('the days of a long text', () => {
  it('are found where they stand, with the words around them', () => {
    const text = `${'word '.repeat(100)}on Friday, 25 December 2026, ${'more '.repeat(100)}and 5 January.`;
    const [first, second] = daysIn(text);
    expect(text.slice(first!.start, first!.end)).toBe('Friday, 25 December 2026');
    expect(first).toMatchObject({ weekday: 5, year: 2026 });
    expect(text.slice(second!.start, second!.end)).toBe('5 January');
  });
});
