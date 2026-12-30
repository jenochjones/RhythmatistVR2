import { modeFromUrl } from './session.js';
// GitHub Pages routing: ?mode=spectate&room=ID (play is default, ?room=ID).
// Local Node server also serves /play and /spectate paths.
if (modeFromUrl(location.pathname, location.search) === 'spectate') {
  import('./spectate.js').then(m => m.startSpectate());
} else {
  import('./play.js').then(m => m.startPlay());
}
