import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { createDb, runMigrations, type Db } from './db/index.js';
import * as s from './db/schema.js';

type Ex = Omit<typeof s.exercises.$inferInsert, 'lessonId' | 'order'>;

const vocab = [
  ['hello', 'привет', '[həˈləʊ]', 'Hello, my name is Anna.'],
  ['goodbye', 'до свидания', '[ˌɡʊdˈbaɪ]', 'Goodbye, see you tomorrow.'],
  ['thank you', 'спасибо', '[ˈθæŋk juː]', 'Thank you very much.'],
  ['please', 'пожалуйста', '[pliːz]', 'Sit down, please.'],
  ['yes', 'да', '[jes]', 'Yes, I am.'],
  ['no', 'нет', '[nəʊ]', 'No, I am not.'],
  ['water', 'вода', '[ˈwɔːtə]', 'I drink water.'],
  ['apple', 'яблоко', '[ˈæpl]', 'This is an apple.'],
  ['book', 'книга', '[bʊk]', 'I read a book.'],
  ['friend', 'друг', '[frend]', 'He is my friend.'],
];

const theory1 = `# Приветствия

- **Hello** — привет
- **Goodbye** — до свидания
- **Thank you** — спасибо

Фраза **My name is …** значит «Меня зовут …».`;

const theory2 = `# Глагол to be

| Местоимение | Форма |
|---|---|
| I | am |
| you / we / they | are |
| he / she / it | is |

Пример: **I am a student.**`;

const lesson1: Ex[] = [
  { type: 'choice', prompt: 'Как переводится «hello»?', payload: { options: ['привет', 'пока', 'спасибо'], answer: 0 } },
  { type: 'listening', prompt: 'Послушайте и выберите, что услышали', audioUrl: '', payload: { text: 'Thank you', options: ['Hello', 'Thank you', 'Goodbye'], answer: 1 } },
  { type: 'match_pairs', prompt: 'Соедините пары', payload: { pairs: [['hello', 'привет'], ['goodbye', 'до свидания'], ['please', 'пожалуйста']] } },
  { type: 'type_word', prompt: 'Напишите по-английски: «спасибо» (2 слова)', payload: { answer: 'thank you', accept: ['thanks'] } },
];

const lesson2: Ex[] = [
  { type: 'fill_blank', prompt: 'Вставьте пропущенное слово', payload: { sentence: 'I ___ a student.', options: ['am', 'is', 'are'], answer: 'am' } },
  { type: 'fill_blank', prompt: 'Вставьте пропущенное слово', payload: { sentence: 'She ___ my friend.', options: ['am', 'is', 'are'], answer: 'is' } },
  { type: 'sentence_builder', prompt: 'Переведите: «Он мой друг»', payload: { words: ['friend', 'my', 'is', 'He'], answer: ['He', 'is', 'my', 'friend'] } },
  { type: 'choice', prompt: 'Выберите правильную форму: We ___ here.', payload: { options: ['is', 'are', 'am'], answer: 1 } },
];

export function seed(db: Db) {
  if (db.select().from(s.courses).limit(1).get()) return;
  const course = db.insert(s.courses).values({ title: 'Английский с нуля', level: 'A1', description: 'Базовый курс для начинающих' }).returning().get();
  const unit = db.insert(s.units).values({ courseId: course.id, title: 'Знакомство', order: 1 }).returning().get();
  [['Приветствия', theory1, lesson1], ['Глагол to be', theory2, lesson2]].forEach(([title, theory, exs], i) => {
    const l = db.insert(s.lessons).values({ unitId: unit.id, title: title as string, theory: theory as string, order: i + 1 }).returning().get();
    (exs as Ex[]).forEach((e, j) => db.insert(s.exercises).values({ ...e, lessonId: l.id, order: j + 1 }).run());
  });
  for (const [word, translation, transcription, example] of vocab) {
    db.insert(s.vocabItems).values({ word, translation, transcription, example }).run();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = createDb(config.dbPath);
  runMigrations(db);
  seed(db);
  console.log('seed ok');
}
