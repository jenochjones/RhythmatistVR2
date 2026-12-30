const path=location.pathname;
if(path.startsWith('/spectate')){
  import('./spectate.js').then(m=>m.startSpectate());
}else{
  // '/' and '/play?room=ID' are the VR duelist mode.
  import('./play.js').then(m=>m.startPlay());
}
