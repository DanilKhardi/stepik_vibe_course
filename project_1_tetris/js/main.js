// ============================================================================
// Точка входа: создаёт игру, подключает управление и запускает игровой цикл.
// Здесь же обновляются цифры на панелях, показываются экраны и сохраняется рекорд.
// ============================================================================

// ---------- Рекорд ----------

const RECORD_KEY = 'tetris-record'; // под этим ключом рекорд лежит в localStorage

// Прочитать рекорд. localStorage может быть недоступен (например, в режиме
// инкогнито с запретом на хранение) — тогда просто играем без рекорда.
function loadRecord() {
  try {
    return Number(localStorage.getItem(RECORD_KEY)) || 0;
  } catch {
    return 0;
  }
}

// Сохранить рекорд
function saveRecord(value) {
  try {
    localStorage.setItem(RECORD_KEY, String(value));
  } catch {
    // сохранить не вышло — ничего не делаем
  }
}

// Число с разрядами: 12345 → «12 345»
function format(number) {
  return number.toLocaleString('ru-RU');
}

// ---------- Элементы интерфейса ----------

const els = {
  board: document.getElementById('board'),
  boardSlot: document.getElementById('board-slot'),
  hold: document.getElementById('hold-canvas'),
  next: [...document.querySelectorAll('.next-list canvas')],
  score: document.getElementById('score'),
  level: document.getElementById('level'),
  lines: document.getElementById('lines'),
  record: document.getElementById('record'),
  recordPanel: document.getElementById('stat-record'),
  pauseBtn: document.getElementById('btn-pause'),
  // экраны: показывается только один из них (или ни одного — пока идёт игра)
  screens: {
    start: document.getElementById('screen-start'),
    pause: document.getElementById('screen-pause'),
    over: document.getElementById('screen-over'),
  },
  finalScore: document.getElementById('final-score'),
  finalLines: document.getElementById('final-lines'),
  finalLevel: document.getElementById('final-level'),
  finalRecord: document.getElementById('final-record'),
  newRecord: document.getElementById('new-record'),
};

// Чтобы не трогать DOM в каждом кадре, запоминаем, что уже показано на экране
const shown = {};

// ---------- Создание игры ----------

const game = new TetrisGame();
const renderer = new Renderer(els.board, els.hold, els.next);
let record = loadRecord();

initControls(game, { startNewGame, togglePause, pauseIfPlaying });

// ---------- Экраны ----------

// Показать один из экранов: 'start', 'pause', 'over' или null (игра идёт — экранов нет)
function showScreen(name) {
  for (const [key, screen] of Object.entries(els.screens)) screen.hidden = key !== name;
  // Статус кладём в атрибут <body>, чтобы CSS мог на него реагировать
  document.body.dataset.status = game.status;
  els.pauseBtn.disabled = game.status !== 'playing' && game.status !== 'paused';
  els.pauseBtn.querySelector('span').textContent = game.status === 'paused' ? 'Продолжить' : 'Пауза';
}

// Начать новую игру (кнопки «Играть», «Ещё раз», «Начать заново»)
function startNewGame() {
  game.start();
  showScreen(null);
}

// Поставить на паузу или продолжить (клавиша P / Esc и кнопка «Пауза»)
function togglePause() {
  if (game.status !== 'playing' && game.status !== 'paused') return;
  game.togglePause();
  showScreen(game.status === 'paused' ? 'pause' : null);
}

// Пауза против воли игрока — например, когда вкладка стала невидимой
function pauseIfPlaying() {
  if (game.status === 'playing') togglePause();
}

// Игра окончена: показываем итоги и сохраняем рекорд, если он побит
game.onGameOver = () => {
  const isRecord = game.score > record;
  if (isRecord) {
    record = game.score;
    saveRecord(record);
  }
  els.finalScore.textContent = format(game.score);
  els.finalLines.textContent = String(game.lines);
  els.finalLevel.textContent = String(game.level);
  els.finalRecord.textContent = format(record);
  els.newRecord.hidden = !isRecord;
  showScreen('over');
};

// Назначить кнопке действие. После клика снимаем фокус с кнопки, иначе
// пробел (который в игре делает hard drop) снова «нажмёт» её.
function onClick(id, handler) {
  const button = document.getElementById(id);
  button.addEventListener('click', () => {
    handler();
    button.blur();
  });
}

onClick('btn-play', startNewGame);
onClick('btn-again', startNewGame);
onClick('btn-restart', startNewGame);
onClick('btn-resume', togglePause);
onClick('btn-pause', togglePause);

// ---------- Размеры ----------

// Подогнать размер поля под окно. Следим за «слотом»: как только он изменится
// (поворот телефона, изменение окна) — пересчитываем размер canvas.
function fitAll() {
  renderer.resize(els.boardSlot.clientWidth, els.boardSlot.clientHeight);
  renderer.fitPreviews();
  shown.next = null;   // canvas пересоздан — превью надо перерисовать
  shown.hold = undefined;
}
new ResizeObserver(fitAll).observe(els.boardSlot);
window.addEventListener('resize', fitAll); // размеры превью заданы в CSS и зависят от окна
fitAll();

// ---------- Панели ----------

// Обновить цифры на панели, если они изменились
function updateStats() {
  // Рекорд показываем сразу новым, как только текущий счёт его побил
  const recordShown = Math.max(record, game.score);
  const values = {
    score: format(game.score),
    level: String(game.level),
    lines: String(game.lines),
    record: format(recordShown),
  };
  for (const [key, value] of Object.entries(values)) {
    if (shown[key] !== value) {
      shown[key] = value;
      els[key].textContent = value;
    }
  }
  const beaten = record > 0 && game.score > record;
  if (shown.beaten !== beaten) {
    shown.beaten = beaten;
    els.recordPanel.classList.toggle('is-beaten', beaten);
  }
}

// Перерисовать превью, если очередь или hold изменились
function updatePreviews() {
  const nextKey = game.queue.join('');
  if (shown.next !== nextKey) {
    shown.next = nextKey;
    game.queue.forEach((type, i) => renderer.drawPreview(els.next[i], type));
  }
  if (shown.hold !== game.hold) {
    shown.hold = game.hold;
    renderer.drawPreview(els.hold, game.hold);
  }
}

// ---------- Игровой цикл ----------

// В каждом кадре продвигаем игру на прошедшее время и перерисовываем всё
let lastTime = performance.now();
function frame(now) {
  // Ограничиваем dt, чтобы после долгой паузы (например, свёрнутой вкладки) фигура не прыгала
  const dt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;
  game.update(dt);
  renderer.draw(game);
  updateStats();
  updatePreviews();
  requestAnimationFrame(frame);
}

showScreen('start'); // при загрузке показываем экран старта
requestAnimationFrame(frame);
