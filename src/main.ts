import './style.css';

// One build, two screens: the game, and `?board` for the second monitor at the booth.
if (new URLSearchParams(location.search).has('board')) {
  void import('./board').then((m) => m.startBoard());
} else {
  void import('./game/app').then((m) => m.startGame());
}
