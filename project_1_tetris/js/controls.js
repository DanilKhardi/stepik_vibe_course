// ============================================================================
// Управление: клавиатура и экранные кнопки.
// Здесь нет правил игры — нажатия просто превращаются в вызовы методов game.
//
// game — объект TetrisGame (логика игры)
// ui    — функции интерфейса из main.js: startNewGame(), togglePause(), pauseIfPlaying()
// ============================================================================

// Автоповтор при удержании «влево»/«вправо» (в миллисекундах):
const REPEAT_DELAY = 170; // пауза после первого нажатия, прежде чем фигура поедет сама
const REPEAT_RATE = 45;   // интервал между сдвигами при удержании

function initControls(game, ui) {
  const held = { ArrowLeft: false, ArrowRight: false }; // какие стрелки зажаты сейчас
  let repeatTimer = null;   // таймер автоповтора
  let activeDir = 0;        // направление, которое держим: -1, 0 или 1

  // ---------- Общие функции для клавиатуры и экранных кнопок ----------

  // Остановить автоповтор
  function stopRepeat() {
    clearTimeout(repeatTimer);
    repeatTimer = null;
  }

  // Начать движение в направлении dir. Первый сдвиг — сразу, а если кнопку
  // продолжают держать, фигура сдвигается сама: сначала через REPEAT_DELAY,
  // потом каждые REPEAT_RATE мс.
  function startRepeat(dir) {
    stopRepeat();
    activeDir = dir;
    if (dir === 0) return;
    game.move(dir);
    repeatTimer = setTimeout(function tick() {
      game.move(dir);
      repeatTimer = setTimeout(tick, REPEAT_RATE);
    }, REPEAT_DELAY);
  }

  // Отпустить направление dir. Если вторая стрелка ещё зажата — вернуться к ней.
  function release(dir) {
    if (dir === -1) held.ArrowLeft = false;
    else held.ArrowRight = false;
    if (activeDir === dir) startRepeat(held.ArrowLeft ? -1 : held.ArrowRight ? 1 : 0);
  }

  // Отпустить всё (например, когда окно теряет фокус), чтобы фигура не «уехала»
  function releaseAll() {
    held.ArrowLeft = false;
    held.ArrowRight = false;
    startRepeat(0);
    game.setSoftDrop(false);
  }

  // ---------- Клавиатура ----------

  document.addEventListener('keydown', (e) => {
    switch (e.code) {
      case 'ArrowLeft':
      case 'ArrowRight': {
        e.preventDefault();     // чтобы страница не прокручивалась стрелками
        if (e.repeat) return;   // повторами управляет наш таймер, а не браузер
        held[e.code] = true;
        startRepeat(e.code === 'ArrowLeft' ? -1 : 1);
        break;
      }
      case 'ArrowUp':
        e.preventDefault();
        if (!e.repeat) game.rotate();           // поворот только на первое нажатие
        break;
      case 'ArrowDown':
        e.preventDefault();
        if (!e.repeat) game.setSoftDrop(true);  // зажали «вниз» — падение ускоряется
        break;
      case 'Space':
        e.preventDefault();
        if (e.repeat) break;
        if (game.status === 'playing') game.hardDrop();       // мгновенный сброс
        else if (game.status === 'paused') ui.togglePause();  // на паузе — продолжить
        else ui.startNewGame();                               // на старте и после проигрыша — начать игру
        break;
      case 'Enter':
        // Enter начинает игру или снимает паузу (для тех, кто привык к Enter)
        if (e.repeat) break;
        if (game.status === 'paused' || game.status === 'idle' || game.status === 'over') {
          e.preventDefault();
          if (game.status === 'paused') ui.togglePause();
          else ui.startNewGame();
        }
        break;
      case 'KeyC':
        if (!e.repeat) game.holdPiece();        // отложить фигуру в hold
        break;
      case 'KeyP':
      case 'Escape':
        if (!e.repeat) ui.togglePause();        // пауза / продолжить
        break;
    }
  });

  document.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft') release(-1);
    else if (e.code === 'ArrowRight') release(1);
    else if (e.code === 'ArrowDown') game.setSoftDrop(false); // отпустили «вниз»
  });

  // Если окно потеряло фокус или вкладка спряталась — отпускаем все клавиши
  // и ставим игру на паузу, чтобы фигуры не падали без игрока
  window.addEventListener('blur', () => {
    releaseAll();
    ui.pauseIfPlaying();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      releaseAll();
      ui.pauseIfPlaying();
    }
  });

  // ---------- Экранные кнопки (смартфоны и планшеты) ----------

  // У каждой кнопки в HTML есть data-action — оно и говорит, что кнопка делает.
  // Кнопки «влево», «вправо» и «вниз» можно удерживать — они работают,
  // пока палец лежит на кнопке.
  document.querySelectorAll('.touch-controls [data-action]').forEach((button) => {
    const action = button.dataset.action;

    // Нажатие: выполняем действие кнопки
    function press() {
      switch (action) {
        case 'left': startRepeat(-1); break;
        case 'right': startRepeat(1); break;
        case 'down': game.setSoftDrop(true); break;
        case 'rotate': game.rotate(); break;
        case 'drop': game.hardDrop(); break;
        case 'hold': game.holdPiece(); break;
      }
    }

    // Отпускание: нужно только кнопкам, которые можно удерживать
    function releaseButton() {
      if (action === 'left') release(-1);
      else if (action === 'right') release(1);
      else if (action === 'down') game.setSoftDrop(false);
    }

    button.addEventListener('pointerdown', (e) => {
      e.preventDefault(); // без выделения текста и без «клика» браузера
      // Захватываем указатель: событие отпускания придёт этой кнопке,
      // даже если палец уехал за её пределы
      button.setPointerCapture(e.pointerId);
      button.classList.add('is-pressed');
      press();
    });

    // pointerup и pointercancel приходят благодаря захвату,
    // lostpointercapture — страховка на случай, если захват сорвался
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, () => {
        button.classList.remove('is-pressed');
        releaseButton();
      });
    }

    // Долгое нажатие пальцем не должно открывать контекстное меню браузера
    button.addEventListener('contextmenu', (e) => e.preventDefault());
  });
}
