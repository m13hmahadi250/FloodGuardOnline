/**
 * Browser entry point. The #relief route opens the six-mission convoy simulation. Other routes mount React for menus and the village scene.
 */

import './index.css';
import './atlas.css';
import './realism.css';

// Each original route owns its renderer; hash-only menu navigation needs a new bootstrap.
window.addEventListener('hashchange', () => location.reload());

if (location.hash === '#multiplayer') {
  const host = document.getElementById('root')!;
  host.innerHTML = '<section class="atlas-loading" role="status"><div><small>ONLINE CO-OP MULTIPLAYER</small><h1>FLOODGUARD</h1><p>Opening the crew room…</p><progress aria-label="Loading multiplayer"></progress></div></section>';
  import('./components/Multiplayer').then(m => m.mountMultiplayer(host)).catch(error => { console.error(error); host.innerHTML = '<section class="atlas-loading" role="alert"><div><h1>Multiplayer could not load</h1><p>Please reload the game and try again.</p><a href="/">Return to menu</a></div></section>'; });
} else if (location.hash === '#relief') {
  const host = document.getElementById('root')!;
  host.innerHTML = '<section class="atlas-loading" role="status"><div><small>RIVER ATLAS OF BANGLADESH</small><h1>FLOODGUARD</h1><p>Opening the expedition chart…</p><progress aria-label="Loading mission"></progress></div></section>';
  import('./relief').then((m) => m.startRelief(host)).catch(()=>{host.innerHTML='<section class="atlas-loading" role="alert"><div><h1>Expedition could not start</h1><p>Check WebGL support and reload the mission.</p><button>Retry</button></div></section>';host.querySelector('button')!.onclick=()=>location.reload();});
} else Promise.all([import('react-dom/client'), import('./App')]).then(([{createRoot}, {default: App}]) => createRoot(document.getElementById('root')!).render(<App />));
