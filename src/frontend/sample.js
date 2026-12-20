// An invented student, so that the plan can be seen before the first lecture is uploaded.
const DAY = 86_400;
// "days ago, kind right/total": q is a test, t is an explanation in own words.
const COURSES = [
  { title: "Базы данных", exam: 9, mocks: [[6, 10, 20, 47], [1, 12, 20, 56]], lectures: [
    ["Таблицы", [["CSV как таблица", "12 q5/5", "8 q5/5"], ["Типы данных", "12 q5/6", "9 q3/5", "4 q5/5"], ["Строки и столбцы", "12 q5/5", "7 t4/5"], ["NULL", "11 q1/3", "4 q7/8"]]],
    ["Ключи и связи", [["Первичный ключ", "9 q5/5", "5 t3/5"], ["Внешний ключ", "9 q1/3", "4 q2/4"], ["Один ко многим", "8 q3/5"], ["Нормализация"]]],
    ["Запросы", [["Фильтр WHERE", "6 q5/5", "3 t5/5"], ["Сортировка", "6 q7/8"], ["Группировка", "5 q0/2"], ["Подсчёт строк", "5 q5/5", "1 q5/5"]]],
    ["Соединения", [["JOIN", "2 q1/3"], ["Подзапросы", "2 q2/4"], ["Псевдонимы", "2 q5/5"], ["LEFT JOIN", "1 q4/6"]]],
    ["Скорость", [["Индексы", "1 q3/5"], ["Транзакции", "1 q5/5"], ["SQL-инъекции"], ["Гонки"]]]],
  links: [["Внешний ключ", "Первичный ключ"], ["Один ко многим", "Внешний ключ"], ["JOIN", "Внешний ключ"], ["LEFT JOIN", "JOIN"], ["LEFT JOIN", "NULL"],
    ["Подзапросы", "Фильтр WHERE"], ["Индексы", "Первичный ключ"], ["Группировка", "Строки и столбцы"], ["Первичный ключ", "Строки и столбцы"], ["SQL-инъекции", "Фильтр WHERE"], ["Гонки", "Транзакции"]] },
  { title: "Компьютерные сети", exam: 13, mocks: [[2, 13, 20, 58]], lectures: [
    ["Как ходят пакеты", [["Модель из уровней", "10 q5/5", "6 q5/5"], ["IP-адрес", "10 q5/5", "5 t4/4"], ["Маска подсети", "9 q1/3", "3 q3/5"], ["Маршрутизатор", "9 q7/8"]]],
    ["Надёжная доставка", [["TCP", "7 q5/5", "2 t4/5"], ["UDP", "7 q5/5"], ["Порты", "6 q5/6"], ["Потеря пакетов"]]],
    ["Веб", [["DNS", "3 q5/5"], ["HTTP", "3 q7/8"], ["TLS", "2 q0/2"], ["Кеш"]]]],
  links: [["Маска подсети", "IP-адрес"], ["Маршрутизатор", "IP-адрес"], ["TCP", "Порты"], ["HTTP", "TCP"], ["TLS", "TCP"], ["HTTP", "DNS"]] },
  { title: "Математический анализ", exam: 17, mocks: [], lectures: [
    ["Пределы", [["Предел функции", "8 q5/5", "4 q3/5"], ["Непрерывность", "8 q1/3"], ["Правило Лопиталя", "7 q5/5"]]],
    ["Производная", [["Производная в точке", "4 q5/5"], ["Сложная функция", "4 q2/4"], ["Экстремумы"]]],
    ["Интеграл", [["Первообразная"], ["Замена переменной"], ["По частям"]]]],
  links: [["Производная в точке", "Предел функции"], ["Правило Лопиталя", "Производная в точке"], ["Экстремумы", "Производная в точке"], ["Замена переменной", "Сложная функция"], ["Первообразная", "Производная в точке"]] },
];

const KIND = { q: "quiz", t: "text" };
function review(text, seconds) {
  const [, ago, kind, right, total] = /^(\d+) ([qt])(\d+)\/(\d+)$/.exec(text);
  return [seconds - Number(ago) * DAY, KIND[kind], Number(right), Number(total)];
}
function isoDate(ms) {
  const d = new Date(ms);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

export function sample(now = Date.now()) {
  const seconds = Math.floor(now / 1000);
  return { courses: COURSES.map(({ title, exam, mocks, lectures, links }, c) => {
    const ref = new Map(lectures.flatMap(([, topics], n) => topics.map(([name], i) => [name, `sample${c}${n}/t${i}`])));
    return {
      title, exam: isoDate(now + exam * DAY * 1000), mocks: mocks.map(([ago, ...rest]) => [seconds - ago * DAY, ...rest]),
      links: { all: links.map(([a, b]) => `${ref.get(a)}>${ref.get(b)}`) },
      lectures: lectures.map(([name, topics], n) => ({
        lecture_id: `sample${c}${n}`, title: name, status: "COMPLETED", created_at: seconds - (13 - n * 3) * DAY,
        topics: topics.map(([topic, ...reviews], i) => ({ id: `t${i}`, title: topic, start: i * 600, quiz: true, reviews: reviews.map((r) => review(r, seconds)) })),
      })),
    };
  }) };
}
