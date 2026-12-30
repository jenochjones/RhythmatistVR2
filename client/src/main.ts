import { modeFromUrl } from './session.js';
// GitHub Pages routing: ?mode=spectate&room=ID, ?mode=mobile&room=ID
// (play is default, ?room=ID). Local Node server also serves /play,
// /spectate and /mobile paths.
const mode = modeFromUrl(location.pathname, location.search);
if (mode === 'spectate') {
  import('./spectate.js').then(m => m.startSpectate());
} else if (mode === 'mobile') {
  import('./mobile.js').then(m => m.startMobile());
} else {
  import('./play.js').then(m => m.startPlay());
}
