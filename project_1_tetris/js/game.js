// ============================================================================
// Логика игры. В этом файле нет ни Canvas, ни DOM — только правила Тетриса:
// поле, текущая фигура, счёт и переходы из состояния в состояние.
//
// Как этим пользоваться:
//   game.start()                 — начать новую игру
//   game.move(-1) / game.move(1) — сдвинуть фигуру влево / вправо
//   game.rotate()                — повернуть по часовой стрелке
//   game.setSoftDrop(true/false) — зажать / отпустить «ускоренное падение»
//   game.hardDrop()              — мгновенно сбросить фигуру вниз
//   game.holdPiece()             — отложить фигуру в hold
//   game.togglePause()           — пауза / продолжить
//   game.update(dt)              — вызвать в каждом кадре (dt — секунды)
// Интерфейс (main.js) читает состояние игры и рисует его.
// ============================================================================

const COLS = 10;        // ширина поля в клетках
const ROWS = 20;        // видимая высота поля в клетках
const HIDDEN_ROWS = 2;  // невидимые ряды над полем: в них «рождаются» новые фигуры
const TOTAL_ROWS = ROWS + HIDDEN_ROWS;

const LINE_POINTS = [0, 100, 300, 500, 800]; // очки за 0, 1, 2, 3, 4 линии за раз
const LINES_PER_LEVEL = 10;                  // каждые 10 линий уровень растёт на 1
const SOFT_DROP_INTERVAL = 0.05;             // секунд на клетку, когда зажата «вниз»
const CLEAR_DURATION = 0.25;                 // сколько секунд «горят» линии, прежде чем исчезнуть

class TetrisGame {
  constructor() {
    this.onGameOver = null; // колбэк: интерфейс назначит его, чтобы показать экран проигрыша
    this.reset();
  }

  // Сбросить все игровые данные в начальное состояние
  reset() {
    this.grid = this.createEmptyGrid(); // поле: null — пусто, 'T' — здесь лежит блок фигуры T
    this.piece = null;                  // текущая фигура { type, matrix, x, y }
    this.queue = [];                    // очередь следующих фигур
    this.bag = [];                      // текущий «мешок», из которого берём фигуры
    this.hold = null;                   // отложенная фигура (тип) или null
    this.holdUsed = false;              // hold уже использован для текущей фигуры
    this.score = 0;
    this.lines = 0;                     // всего сожжено линий
    this.level = 1;
    this.dropTimer = 0;                 // сколько секунд фигура уже падает
    this.softDropping = false;          // зажата ли клавиша «вниз»
    this.clearing = null;               // какие ряды сейчас сжигаются: { rows, timer } или null
    this.status = 'idle';               // idle | playing | paused | over
    this.updateSpeed();
  }

  // Начать новую игру
  start() {
    this.reset();
    this.status = 'playing';
    this.spawnNext();
  }

  // Поставить игру на паузу или продолжить. Возвращает новый статус.
  togglePause() {
    if (this.status === 'playing') {
      this.status = 'paused';
      this.softDropping = false;
    } else if (this.status === 'paused') {
      this.status = 'playing';
    }
    return this.status;
  }

  // Скорость падения для текущего уровня: с каждым уровнем фигуры падают
  // на 15% быстрее. На 1-м уровне — 1 секунда на клетку.
  updateSpeed() {
    this.dropInterval = Math.pow(0.85, this.level - 1);
  }

  // Пустое поле: TOTAL_ROWS рядов по COLS клеток
  createEmptyGrid() {
    return Array.from({ length: TOTAL_ROWS }, () => new Array(COLS).fill(null));
  }

  // Можно ли сейчас управлять фигурой
  canAct() {
    return this.status === 'playing' && this.piece !== null;
  }

  // Главный «тик» игры: вызывается каждый кадр, dt — сколько секунд прошло.
  update(dt) {
    if (this.status !== 'playing') return;

    // Идёт анимация сжигания линий — просто ждём, пока она закончится
    if (this.clearing) {
      this.clearing.timer += dt;
      if (this.clearing.timer >= CLEAR_DURATION) this.finishClear();
      return;
    }
    if (!this.piece) return;

    // Гравитация: когда таймер превышает интервал, фигура падает на клетку.
    // Если зажата «вниз», фигура падает быстрее, но не медленнее обычной скорости уровня
    const interval = this.softDropping ? Math.min(SOFT_DROP_INTERVAL, this.dropInterval) : this.dropInterval;
    this.dropTimer += dt;
    while (this.dropTimer >= interval) {
      this.dropTimer -= interval;
      if (!this.stepDown()) break; // фигура зафиксировалась — дальше падать нечему
    }
  }

  // Сдвинуть фигуру на клетку вниз. Если ниже некуда — зафиксировать её на поле.
  // Возвращает true, если фигура сдвинулась, и false, если зафиксировалась.
  stepDown() {
    if (this.canPlace(this.piece.matrix, this.piece.x, this.piece.y + 1)) {
      this.piece.y += 1;
      return true;
    }
    this.lockPiece();
    return false;
  }

  // Включить (on = true) или выключить ускоренное падение.
  // При включении фигура сразу делает шаг вниз, чтобы игра отзывалась мгновенно.
  setSoftDrop(on) {
    this.softDropping = on;
    if (on && this.canAct()) {
      this.dropTimer = 0;
      this.stepDown();
    }
  }

  // Мгновенный сброс (hard drop): фигура сразу падает до упора и фиксируется
  hardDrop() {
    if (!this.canAct()) return;
    while (this.canPlace(this.piece.matrix, this.piece.x, this.piece.y + 1)) {
      this.piece.y += 1;
    }
    this.lockPiece();
  }

  // Проверка коллизий: можно ли поместить матрицу фигуры в клетку (x, y)?
  // Нельзя, если фигура выходит за стены или за пол или пересекает уже лежащие блоки.
  canPlace(matrix, x, y) {
    for (let row = 0; row < matrix.length; row++) {
      for (let col = 0; col < matrix[row].length; col++) {
        if (!matrix[row][col]) continue;             // пустая клетка матрицы — не проверяем
        const gx = x + col;                          // координаты клетки на поле
        const gy = y + row;
        if (gx < 0 || gx >= COLS || gy >= TOTAL_ROWS) return false; // стены и пол
        if (gy >= 0 && this.grid[gy][gx]) return false;             // место занято
      }
    }
    return true;
  }

  // Сдвинуть фигуру по горизонтали: dx = -1 влево, +1 вправо.
  // Возвращает true, если сдвиг получился.
  move(dx) {
    if (!this.canAct()) return false;
    if (!this.canPlace(this.piece.matrix, this.piece.x + dx, this.piece.y)) return false;
    this.piece.x += dx;
    return true;
  }

  // Повернуть фигуру на 90° по часовой стрелке.
  // Если после поворота фигура задевает стену или другие блоки, пробуем немного
  // её сдвинуть — это называется «wall kick». Перебираем сдвиги по порядку
  // и берём первый, с которым фигура помещается.
  rotate() {
    if (!this.canAct()) return false;
    const rotated = rotateMatrix(this.piece.matrix);
    const kicks = [[0, 0], [-1, 0], [1, 0], [0, -1], [-2, 0], [2, 0]];
    for (const [dx, dy] of kicks) {
      if (this.canPlace(rotated, this.piece.x + dx, this.piece.y + dy)) {
        this.piece.matrix = rotated;
        this.piece.x += dx;
        this.piece.y += dy;
        return true;
      }
    }
    return false; // не получилось повернуть даже со сдвигом
  }

  // Взять следующую фигуру из очереди и поставить её на поле
  spawnNext() {
    this.refillQueue();
    const type = this.queue.shift();
    this.refillQueue();
    this.holdUsed = false; // новая фигура — hold снова можно использовать
    this.spawnPiece(type);
  }

  // Поставить фигуру заданного типа в стартовую позицию над полем.
  // Если ей некуда появиться (стек дорос до верха) — игра окончена.
  spawnPiece(type) {
    const matrix = PIECES[type].matrix.map((row) => [...row]); // копия, чтобы повороты не портили оригинал
    const piece = { type, matrix, x: Math.floor((COLS - matrix.length) / 2), y: 0 };
    this.piece = piece;
    this.dropTimer = 0;
    if (!this.canPlace(matrix, piece.x, piece.y)) {
      this.gameOver();
      return;
    }
    // Новая фигура сразу делает шаг вниз, чтобы появиться на экране, а не над ним
    if (this.canPlace(matrix, piece.x, piece.y + 1)) piece.y += 1;
  }

  // Отложить текущую фигуру в hold и взять вместо неё другую: ту, что уже лежала
  // в hold, а если hold ещё пуст — следующую из очереди. Отложенная фигура
  // всегда возвращается в стартовом положении. Повторно hold можно использовать
  // только после того, как новая фигура зафиксируется.
  holdPiece() {
    if (!this.canAct() || this.holdUsed) return false;
    const current = this.piece.type;
    if (this.hold === null) {
      this.hold = current;
      this.spawnNext();
    } else {
      const swapped = this.hold;
      this.hold = current;
      this.spawnPiece(swapped);
    }
    this.holdUsed = true;
    return true;
  }

  // Узнать, на сколько клеток вниз упадёт текущая фигура, если её не двигать.
  // Интерфейс рисует на этом месте «призрака» — контур фигуры в точке посадки.
  getDropY() {
    let y = this.piece.y;
    while (this.canPlace(this.piece.matrix, this.piece.x, y + 1)) y += 1;
    return y;
  }

  // Пополнить очередь, пока в ней не станет 3 фигуры (столько показываем в превью)
  refillQueue() {
    while (this.queue.length < 3) {
      if (this.bag.length === 0) this.bag = createBag(); // мешок кончился — берём новый
      this.queue.push(this.bag.pop());
    }
  }

  // Зафиксировать фигуру: записать её блоки в поле, найти заполненные ряды
  // и либо сжечь их, либо сразу выдать следующую фигуру.
  lockPiece() {
    const { matrix, x, y, type } = this.piece;
    let allHidden = true; // вся ли фигура осталась выше видимого поля
    matrix.forEach((row, r) => row.forEach((filled, c) => {
      if (!filled) return;
      if (y + r >= HIDDEN_ROWS) allHidden = false;
      if (y + r >= 0) this.grid[y + r][x + c] = type; // выше поля блоки не записываем
    }));
    this.piece = null;

    // Фигура зафиксировалась, но её целиком не видно — стек перелился через край
    if (allHidden) {
      this.gameOver();
      return;
    }

    // Ищем ряды, в которых заполнены все клетки
    const fullRows = [];
    for (let row = 0; row < TOTAL_ROWS; row++) {
      if (this.grid[row].every((cell) => cell !== null)) fullRows.push(row);
    }

    if (fullRows.length > 0) {
      // Сначала линии «горят», а уже потом исчезают — см. update() и finishClear()
      this.clearing = { rows: fullRows, timer: 0 };
    } else {
      this.spawnNext();
    }
  }

  // Закончить сжигание: убрать линии, начислить очки и поднять уровень
  finishClear() {
    const count = this.clearing.rows.length;

    // Оставляем только незаполненные ряды, а сверху доливаем столько же пустых —
    // так всё, что было выше сгоревших линий, опускается вниз
    this.grid = this.grid.filter((_, row) => !this.clearing.rows.includes(row));
    while (this.grid.length < TOTAL_ROWS) this.grid.unshift(new Array(COLS).fill(null));
    this.clearing = null;

    this.score += LINE_POINTS[count];
    this.lines += count;
    // Уровень растёт на 1 за каждые LINES_PER_LEVEL линий: 1–9 линий → 1-й уровень,
    // 10–19 → 2-й и так далее
    this.level = Math.floor(this.lines / LINES_PER_LEVEL) + 1;
    this.updateSpeed();

    this.spawnNext();
  }

  // Игра окончена
  gameOver() {
    this.status = 'over';
    this.softDropping = false;
    if (this.onGameOver) this.onGameOver();
  }
}
