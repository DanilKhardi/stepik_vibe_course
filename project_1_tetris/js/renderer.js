// ============================================================================
// Отрисовка игры на Canvas. Renderer не знает правил Тетриса — он только
// берёт состояние игры и рисует его: поле, «призрака», текущую фигуру и превью.
// Константы поля (COLS, ROWS, HIDDEN_ROWS) берутся из game.js.
// ============================================================================

class Renderer {
  constructor(boardCanvas, holdCanvas, nextCanvases) {
    this.board = boardCanvas;
    this.ctx = boardCanvas.getContext('2d');
    this.holdCanvas = holdCanvas;
    this.nextCanvases = nextCanvases;
    this.cell = 24; // размер одной клетки поля в CSS-пикселях (задаётся в resize)
    this.styles = createBlockStyles();
  }

  // ---------- Размеры ----------

  // Подобрать размер поля под свободное место, сохраняя пропорции 10×20.
  // Клетка — целое число пикселей, чтобы линии и блоки были чёткими.
  resize(availableWidth, availableHeight) {
    this.cell = Math.max(8, Math.floor(Math.min(availableWidth / COLS, availableHeight / ROWS)));
    const width = this.cell * COLS;
    const height = this.cell * ROWS;
    this.board.style.width = width + 'px';
    this.board.style.height = height + 'px';
    this.setupBackingStore(this.board, width, height);
  }

  // Подготовить маленькие canvas (Hold и «Следующие») к рисованию.
  // Их размер на экране задан в CSS — здесь мы только подстраиваем сетку пикселей.
  fitPreviews() {
    for (const canvas of [this.holdCanvas, ...this.nextCanvases]) {
      this.setupBackingStore(canvas, canvas.clientWidth, canvas.clientHeight);
    }
  }

  // Настроить внутреннюю сетку пикселей под размер cssWidth × cssHeight.
  // Чтобы картинка была чёткой на дисплеях с высокой плотностью (Retina),
  // число пикселей умножается на devicePixelRatio, а рисуем мы в обычных CSS-пикселях.
  setupBackingStore(canvas, cssWidth, cssHeight) {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    canvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ---------- Игровое поле ----------

  // Нарисовать текущее состояние игры
  draw(game) {
    const ctx = this.ctx;
    const cell = this.cell;
    const width = cell * COLS;
    const height = cell * ROWS;

    ctx.clearRect(0, 0, width, height);

    // 1. Сетка поля: тонкие линии между клетками
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    for (let col = 1; col < COLS; col++) {
      ctx.fillRect(col * cell, 0, 1, height);
    }
    for (let row = 1; row < ROWS; row++) {
      ctx.fillRect(0, row * cell, width, 1);
    }

    // 2. Лежащие на поле блоки. Верхние HIDDEN_ROWS рядов невидимы — там появляются фигуры,
    //    поэтому рисуем только ряды с HIDDEN_ROWS по TOTAL_ROWS
    for (let row = HIDDEN_ROWS; row < TOTAL_ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const type = game.grid[row][col];
        if (type) this.paintBlock(ctx, col * cell, (row - HIDDEN_ROWS) * cell, cell, this.styles[type]);
      }
    }

    // 3. Сжигаемые линии вспыхивают белым и плавно гаснут, пока идёт анимация
    if (game.clearing) {
      const fade = 1 - game.clearing.timer / CLEAR_DURATION; // яркость: от 1 к 0
      ctx.fillStyle = `rgba(255, 255, 255, ${0.35 + 0.65 * fade})`;
      for (const row of game.clearing.rows) {
        ctx.fillRect(0, (row - HIDDEN_ROWS) * cell, width, cell);
      }
    }

    // 4. Текущая фигура и её «призрак»
    if (game.piece) {
      const ghostY = game.getDropY();
      // Призрак — контур на месте, куда фигура упадёт. Если она уже стоит там,
      // где упадёт, призрак не нужен — он совпал бы с самой фигурой
      if (ghostY !== game.piece.y) this.drawPiece(ctx, game.piece, ghostY, true);
      this.drawPiece(ctx, game.piece, game.piece.y, false);
    }
  }

  // Нарисовать фигуру в позиции y (в клетках поля). ghost = true — рисовать
  // только контур, так показывается место будущей посадки фигуры.
  drawPiece(ctx, piece, y, ghost) {
    const style = this.styles[piece.type];
    piece.matrix.forEach((row, r) => row.forEach((filled, c) => {
      if (!filled || y + r < HIDDEN_ROWS) return; // невидимые ряды не рисуем
      const px = (piece.x + c) * this.cell;
      const py = (y + r - HIDDEN_ROWS) * this.cell;
      this.paintBlock(ctx, px, py, this.cell, style, ghost);
    }));
  }

  // ---------- Превью (Hold и «Следующие») ----------

  // Нарисовать фигуру по центру маленького canvas. type = null — очистить его.
  drawPreview(canvas, type) {
    const ctx = canvas.getContext('2d');
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    ctx.clearRect(0, 0, width, height);
    if (!type) return;

    const matrix = PIECES[type].matrix;
    // Ищем рамку вокруг заполненных клеток, чтобы центрировать именно фигуру,
    // а не всю её матрицу (у фигур I и O по краям матрицы есть пустые строки)
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    matrix.forEach((row, r) => row.forEach((filled, c) => {
      if (!filled) return;
      minX = Math.min(minX, c);
      maxX = Math.max(maxX, c);
      minY = Math.min(minY, r);
      maxY = Math.max(maxY, r);
    }));
    const cellsWide = maxX - minX + 1;
    const cellsHigh = maxY - minY + 1;

    // Самая широкая фигура — I (4 клетки), самая высокая — I вертикально (но в превью
    // фигуры всегда в стартовом положении, так что достаточно 3 клеток в высоту)
    const cell = Math.floor(Math.min(width / 4.4, height / 3));
    const offsetX = Math.round((width - cellsWide * cell) / 2) - minX * cell;
    const offsetY = Math.round((height - cellsHigh * cell) / 2) - minY * cell;
    const style = this.styles[type];
    matrix.forEach((row, r) => row.forEach((filled, c) => {
      if (filled) this.paintBlock(ctx, offsetX + c * cell, offsetY + r * cell, cell, style);
    }));
  }

  // ---------- Блоки ----------

  // Нарисовать один блок размером size в пиксельных координатах (px, py).
  // У блока есть «фаска»: светлая полоса сверху и слева, тёмная снизу и справа —
  // так фигуры выглядят объёмными, как в классическом Тетрисе.
  // ghost = true — рисуется только полупрозрачный контур.
  paintBlock(ctx, px, py, size, style, ghost = false) {
    if (ghost) {
      const inset = 2;
      ctx.globalAlpha = 0.12; // едва заметная заливка
      ctx.fillStyle = style.base;
      ctx.fillRect(px + inset, py + inset, size - inset * 2, size - inset * 2);
      ctx.globalAlpha = 0.65; // и чёткий контур
      ctx.strokeStyle = style.base;
      ctx.lineWidth = 2;
      ctx.strokeRect(px + inset, py + inset, size - inset * 2, size - inset * 2);
      ctx.globalAlpha = 1;
      return;
    }
    const gap = Math.max(1, Math.round(size * 0.06)); // зазор между блоками
    const s = size - gap;                             // размер самого блока
    const bevel = Math.max(2, Math.round(s * 0.18));  // ширина фаски
    ctx.fillStyle = style.base;
    ctx.fillRect(px, py, s, s);
    ctx.fillStyle = style.light; // блик: сверху и слева
    ctx.fillRect(px, py, s, bevel);
    ctx.fillRect(px, py + bevel, bevel, s - bevel);
    ctx.fillStyle = style.dark;  // тень: снизу и справа
    ctx.fillRect(px, py + s - bevel, s, bevel);
    ctx.fillRect(px + s - bevel, py, bevel, s - bevel);
  }
}

// Посчитать для каждой фигуры три оттенка её цвета: основной, блик (светлее)
// и тень (темнее). Считается один раз при запуске.
function createBlockStyles() {
  const styles = {};
  for (const [type, piece] of Object.entries(PIECES)) {
    styles[type] = {
      base: piece.color,
      light: shade(piece.color, 0.45),
      dark: shade(piece.color, -0.4),
    };
  }
  return styles;
}

// Осветлить (amount > 0) или затемнить (amount < 0) цвет в формате '#rrggbb'.
// amount = 0.4 означает «подмешать 40% белого», amount = -0.4 — «смешать с 40% чёрного».
function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((value) => {
    const target = amount > 0 ? 255 : 0; // с каким цветом смешиваем
    return Math.round(value + (target - value) * Math.abs(amount));
  });
  return `rgb(${channels.join(',')})`;
}
