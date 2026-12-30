import * as THREE from 'three';
import { ArenaView } from './renderer.js';
import { Net, roomFromUrl } from './net.js';
import { makeHud } from './hud.js';
export function startSpectate(){
  const room=roomFromUrl(); const net=new Net(room,'spectator'); const hud=makeHud(room,{spectate:true});
  const renderer=new THREE.WebGLRenderer({antialias:true}); renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.setSize(innerWidth,innerHeight); document.getElementById('app')!.appendChild(renderer.domElement);
  const scene=new THREE.Scene(); scene.background=new THREE.Color(0x0b0e13);
  const aspect=innerWidth/innerHeight; const viewH=9.6;
  const camera=new THREE.OrthographicCamera(-viewH*aspect/2,viewH*aspect/2,viewH/2,-viewH/2,0.1,60);
  camera.position.set(0,18,0.001); camera.lookAt(0,0,0); // top-down over the 12x8 arena
  const view=new ArenaView(); scene.add(view.group);
  document.getElementById('reset')!.addEventListener('click',()=>net.send({type:'reset'}));
  net.onEvent=e=>{ if(e.message)hud.toast(e.message); };
  net.onStatus=m=>hud.toast(m);
  net.onWelcome=()=>hud.toast(`Spectating room ${room}`);
  net.connect();
  addEventListener('resize',()=>{const a=innerWidth/innerHeight;camera.left=-viewH*a/2;camera.right=viewH*a/2;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
  renderer.setAnimationLoop(()=>{const debug=(document.getElementById('debug') as HTMLInputElement|null)?.checked??false;
    view.update(net.state,performance.now()/1000,debug); hud.update(net.state); renderer.render(scene,camera);});
}
