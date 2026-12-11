const INACTIVIDAD_MS = 60_000;
const QR_MS = 45_000;
const ICONOS = { bici:'🚲', pelota:'⚽', 'muñeca':'🪆', autito:'🚗', videojuego:'🎮', libro:'📚', peluche:'🧸', 'juego de mesa':'🎲',
  dinosaurio:'🦖', patines:'🛼', tablet:'📱', robot:'🤖', 'pintura y colores':'🎨', cocinita:'🍳', guitarra:'🎸', pileta:'🏊' };

const $ = (s) => document.querySelector(s);
const estado = { nombre:'', carta:'', dictado:'', regalos:[], modo:'' };
let cfg = { demo:false, regalos:Object.keys(ICONOS) };
let actual = 'inicio', timerInactivo, timerPantalla, sondeo;

// ---------- Navegación ----------
function ir(p) {
  clearTimeout(timerPantalla); clearInterval(sondeo);
  document.querySelectorAll('.pantalla').forEach((s) => s.classList.toggle('activa', s.id === 'p-' + p));
  actual = p; document.body.dataset.p = p;
  document.querySelectorAll('.nom').forEach((n) => (n.textContent = estado.nombre));
  if (p === 'inicio') reiniciar();
  if (p === 'qr') timerPantalla = setTimeout(() => ir('inicio'), QR_MS);
  if (p !== 'video') { const v = $('#video'); v.pause(); }
  tocar();
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-ir]'); if (b) ir(b.dataset.ir); });

function reiniciar() {
  Object.assign(estado, { nombre:'', carta:'', dictado:'', regalos:[], modo:'' });
  pintarCampo('nombre'); pintarCampo('carta'); pintarDictado(); pintarRegalos();
}
// Modo kiosco: 60 s sin tocar → inicio y se borra todo (salvo mientras se espera o se ve el video).
function tocar() {
  clearTimeout(timerInactivo);
  if (actual === 'inicio' || actual === 'esperando' || actual === 'video' || actual === 'envio') return;
  timerInactivo = setTimeout(() => ir('inicio'), INACTIVIDAD_MS);
}
['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, tocar, { passive:true }));
document.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- Teclado en pantalla ----------
const FILAS = ['QWERTYUIOP', 'ASDFGHJKLÑ', 'ZXCVBNM'];
document.querySelectorAll('.teclado').forEach((t) => {
  const campo = t.dataset.campo, simple = t.dataset.simple, max = +t.dataset.max;
  const filas = [...FILAS];
  if (!simple) filas[2] += ',.';
  for (const f of filas) {
    const fila = document.createElement('div'); fila.className = 'fila';
    for (const l of f) fila.append(tecla(l, () => escribir(campo, l, max)));
    if (f === filas[2]) { if (simple) fila.append(tecla('á', () => acentuar(campo))); fila.append(tecla('⌫', () => borrar(campo), 'borrar')); }
    t.append(fila);
  }
  if (!simple) {
    const fila = document.createElement('div'); fila.className = 'fila';
    fila.append(tecla('á', () => acentuar(campo)), tecla('espacio', () => escribir(campo, ' ', max), 'ancha'), tecla('¡!', () => escribir(campo, '!', max)), tecla('¿?', () => escribir(campo, '?', max)));
    t.append(fila);
  }
});
function tecla(txt, fn, clase = '') {
  const b = document.createElement('button'); b.className = 'tecla ' + clase; b.textContent = txt;
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); fn(); });
  return b;
}
function escribir(campo, l, max) {
  let v = estado[campo];
  if (v.length >= max) return;
  // Mayúscula al principio de oración, minúscula el resto
  const inicio = !v.trim() || /[.!?]\s*$/.test(v);
  v += campo === 'nombre' ? (v ? l.toLowerCase() : l) : (inicio ? l : l.toLowerCase());
  estado[campo] = v; pintarCampo(campo);
}
function borrar(campo) { estado[campo] = estado[campo].slice(0, -1); pintarCampo(campo); }
function acentuar(campo) {
  const m = { a:'á', e:'é', i:'í', o:'ó', u:'ú', A:'Á', E:'É', I:'Í', O:'Ó', U:'Ú' };
  const v = estado[campo], u = v.slice(-1);
  if (m[u]) { estado[campo] = v.slice(0, -1) + m[u]; pintarCampo(campo); }
}
function pintarCampo(campo) {
  if (campo === 'nombre') $('#campo-nombre').textContent = estado.nombre;
  else { const c = $('#campo-carta'); c.textContent = estado.carta; c.classList.add('escribiendo'); c.scrollTop = c.scrollHeight; }
}
$('#ok-nombre').onclick = () => { if (estado.nombre.trim().length >= 2) ir('modo'); };

// ---------- Dictado ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec, grabador, trozos = [], baseDictado = '';
function pintarDictado(parcial = '') {
  const t = (estado.dictado + ' ' + parcial).trim();
  $('#texto-dictado').innerHTML = t ? '' : '<span class="placeholder">Acá va a aparecer lo que digas…</span>';
  if (t) $('#texto-dictado').textContent = t;
  $('#ok-dictado').disabled = !estado.dictado.trim();
}
const mic = $('#mic');
mic.addEventListener('pointerdown', async (e) => {
  e.preventDefault(); mic.setPointerCapture(e.pointerId); mic.classList.add('grabando');
  baseDictado = estado.dictado;
  if (SR) {
    rec = new SR(); rec.lang = 'es-AR'; rec.interimResults = true; rec.continuous = true;
    rec.onresult = (ev) => {
      let fin = '', parcial = '';
      for (const r of ev.results) (r.isFinal ? (fin += r[0].transcript + ' ') : (parcial += r[0].transcript));
      estado.dictado = (baseDictado + ' ' + fin).trim(); pintarDictado(parcial);
    };
    rec.onerror = () => {};
    rec.start();
  } else {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio:true });
      grabador = new MediaRecorder(stream); trozos = [];
      grabador.ondataavailable = (d) => trozos.push(d.data);
      grabador.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(trozos, { type: grabador.mimeType || 'audio/webm' });
        $('#texto-dictado').textContent = 'Escuchando lo que dijiste…';
        try {
          const r = await fetch('/api/transcribir', { method:'POST', headers:{ 'content-type': blob.type.split(';')[0] }, body: blob });
          const { texto } = await r.json();
          estado.dictado = (baseDictado + ' ' + (texto || '')).trim();
        } catch {}
        pintarDictado();
      };
      grabador.start();
    } catch { mic.classList.remove('grabando'); }
  }
});
const soltar = () => {
  if (!mic.classList.contains('grabando')) return;
  mic.classList.remove('grabando');
  if (rec) { setTimeout(() => rec && rec.stop(), 400); }
  if (grabador && grabador.state === 'recording') grabador.stop();
};
mic.addEventListener('pointerup', soltar); mic.addEventListener('pointercancel', soltar);
$('#ok-dictado').onclick = () => enviar('dictado', estado.dictado);
$('#ok-escrito').onclick = () => { if (estado.carta.trim()) enviar('escrito', estado.carta); };

// ---------- Dibujos ----------
function pintarRegalos() {
  const g = $('#grilla'); g.innerHTML = '';
  for (const r of cfg.regalos) {
    const b = document.createElement('button'); b.className = 'regalo' + (estado.regalos.includes(r) ? ' elegido' : '');
    b.innerHTML = `<span>${ICONOS[r] || '🎁'}</span>${r}`;
    b.onclick = () => {
      const i = estado.regalos.indexOf(r);
      if (i >= 0) estado.regalos.splice(i, 1); else if (estado.regalos.length < 3) estado.regalos.push(r);
      pintarRegalos();
    };
    g.append(b);
  }
  $('#ok-dibujos').disabled = !estado.regalos.length;
}
$('#ok-dibujos').onclick = () => enviar('dibujos', '');

// ---------- Envío ----------
async function enviar(modo, texto) {
  ir('envio');
  const [res] = await Promise.all([
    fetch('/api/cartas', { method:'POST', headers:{ 'content-type':'application/json' },
      body: JSON.stringify({ nombre: estado.nombre, texto, regalos: modo === 'dibujos' ? estado.regalos : [], modo }) })
      .then((r) => r.json()).catch(() => null),
    new Promise((r) => setTimeout(r, 4600)), // dura la animación del sobre
  ]);
  if (!res || res.error) { alert('Uy, algo falló. Probá de nuevo.'); return ir('inicio'); }
  estado.nombre = res.nombre;
  if (res.demo) return esperarVideo(res.codigo);
  $('#qr').innerHTML = res.qr; $('#codigo').textContent = res.codigo;
  ir('qr');
}

// ---------- Video de respuesta ----------
// iPhone/iPad (Safari) no deja reproducir con sonido si no hubo un toque justo antes:
// si el navegador lo bloquea, mostramos un botón grande para que lo toquen.
function reproducir(v) {
  const boton = $('#tocar-video');
  boton.hidden = true; v.muted = false;
  const p = v.play();
  if (p && p.catch) p.catch(() => { boton.hidden = false; });
}
$('#tocar-video').addEventListener('click', () => { const v = $('#video'); $('#tocar-video').hidden = true; v.muted = false; v.play().catch(() => { $('#tocar-video').hidden = false; }); });
$('#video').addEventListener('click', (e) => { const v = e.currentTarget; if (v.paused) reproducir(v); });

// ---------- Modo DEMO ----------
function esperarVideo(codigo) {
  ir('esperando');
  const barra = $('.progreso div'), t0 = Date.now();
  const msjs = ['Sus duendes están preparando la respuesta 🎅', 'Papá Noel se está acomodando la barba…', 'Rodolfo está calentando motores 🦌', '¡Ya casi!'];
  sondeo = setInterval(async () => {
    const s = (Date.now() - t0) / 1000;
    barra.style.width = Math.min(95, 5 + s * 1.2) + '%';
    $('#msj-espera').textContent = msjs[Math.min(msjs.length - 1, Math.floor(s / 20))];
    const r = await fetch(`/api/cartas/${codigo}/estado`).then((x) => x.json()).catch(() => ({}));
    if (r.video) {
      clearInterval(sondeo); barra.style.width = '100%';
      const v = $('#video'); v.src = r.video;
      ir('video'); reproducir(v);
      v.onended = () => { timerPantalla = setTimeout(() => ir('inicio'), 20_000); };
    } else if (['revision_manual', 'descartada', 'error'].includes(r.estado)) {
      clearInterval(sondeo);
      $('#msj-espera').textContent = r.estado === 'revision_manual'
        ? 'Papá Noel quiere leer tu carta con mucha atención. ¡Te va a responder muy pronto! 💌'
        : 'Papá Noel está con mucho trabajo. ¡Gracias por escribirle! 🎄';
      timerPantalla = setTimeout(() => ir('inicio'), 15_000);
    }
  }, 2500);
}

// ---------- Nieve y luces cálidas (como el árbol del shopping) ----------
const nieve = $('#nieve');
for (let i = 0; i < 80; i++) {
  const c = document.createElement('i'), t = 0.25 + Math.random() * 0.7;
  if (i % 3 === 0) c.className = 'dorada';
  c.style.cssText = `left:${Math.random() * 100}vw;width:${t}rem;height:${t}rem;animation-duration:${9 + Math.random() * 12}s;animation-delay:${-Math.random() * 20}s;--dx:${(Math.random() - .5) * 14}vw;opacity:${.35 + Math.random() * .55}`;
  nieve.append(c);
}
for (let i = 0; i < 26; i++) {
  const l = document.createElement('div'), t = 2 + Math.random() * 6;
  l.className = 'luz';
  l.style.cssText = `left:${Math.random() * 100}vw;top:${Math.random() * 75}vh;width:${t}rem;height:${t}rem;animation-duration:${1.5 + Math.random() * 3}s;animation-delay:${-Math.random() * 3}s`;
  nieve.append(l);
}

fetch('/api/kiosco').then((r) => r.json()).then((c) => { cfg = c; pintarRegalos(); }).catch(() => pintarRegalos());
ir('inicio');
