// Shared offline shell. Everything navigates through the existing view and
// conversation controls; no new privileged API surface or second chat store.
import { animate } from 'motion/mini';
import {
  createElement, Search, SquarePen, Pause, Play, Sun, Moon, Monitor, ArrowUpRight, CalendarPlus, RefreshCw, Settings, Shield, BookOpen, Cpu, CalendarRange, ChartNoAxesColumn, MessageCircle, CalendarDays,
  PanelsTopLeft, Workflow, Settings2, ChevronDown, PanelLeft, PictureInPicture2,
  Plus, ListChecks, ShieldCheck, ArrowUp, Mail, Lightbulb, MessageSquare, CornerDownLeft
} from 'lucide';
import { clock, cadence, renderWeather } from './alpine-motion.mjs';
import { paintLandscape } from './landscape';
import rig from '../renderer/character-rig';

const glyphs = { Search, SquarePen, Pause, Play, Sun, Moon, Monitor, ArrowUpRight, CalendarPlus, RefreshCw, Settings, Shield, BookOpen, Cpu, CalendarRange, ChartNoAxesColumn, MessageCircle, CalendarDays,
  PanelsTopLeft, Workflow, Settings2, ChevronDown, PanelLeft, PictureInPicture2,
  Plus, ListChecks, ShieldCheck, ArrowUp, Mail, Lightbulb, MessageSquare, CornerDownLeft };
const byId = id => document.getElementById(id);
const icon = name => {
  const node = createElement(glyphs[name]);
  node.setAttribute('aria-hidden', 'true');
  node.classList.add('glyph');
  return node;
};
for (const el of document.querySelectorAll('[data-glyph]')) el.replaceWith(icon(el.dataset.glyph));

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const theme = document.querySelector('.theme-switch');
const small = matchMedia('(max-width: 820px)');
function placeTheme() {
  if (small.matches) byId('settings-nav').before(theme);
  else byId('ai-status').before(theme);
}
placeTheme();
small.addEventListener('change', placeTheme);
const vistas = Array.from(document.querySelectorAll('.vista'), header => {
  const art = document.createElement('canvas');
  art.width = 680;
  art.height = 216;
  art.setAttribute('aria-hidden', 'true');
  header.prepend(art);
  return art;
});
const toggleMotion = byId('scene-toggle');
const weather = byId('weather');
const motionKey = 'companiondesk.landscape.motion';
let paused = false, visible = false, idle = false, idleTimer;
let terrain, ctx;
try { paused = localStorage.getItem(motionKey) === 'off'; } catch {}
const skyClock = clock(window, t => {
  if (terrain && ctx) renderWeather(ctx,terrain,t);
});
function scheduleMotion() {
  const rate = cadence({hidden:document.hidden, visible, reduced:reduced.matches, paused,
    idle:idle || !document.hasFocus(), compact:small.matches});
  skyClock.set(rate);
}
function refreshMotion() {
  const label = paused ? 'Play background' : 'Pause background';
  toggleMotion.hidden = reduced.matches;
  toggleMotion.title = label;
  toggleMotion.setAttribute('aria-label',label);
  toggleMotion.replaceChildren(icon(paused ? 'Play' : 'Pause'));
  scheduleMotion();
}
function activity() {
  if (idle) { idle = false; scheduleMotion(); }
  clearTimeout(idleTimer);
  if (visible && !document.hidden && !paused && !reduced.matches) {
    idleTimer = setTimeout(() => { idle = true; scheduleMotion(); }, 12000);
  }
}
toggleMotion.addEventListener('click', () => {
  paused = !paused;
  try { localStorage.setItem(motionKey,paused ? 'off' : 'on'); } catch {}
  refreshMotion();
  activity();
});
const watchScene = new IntersectionObserver(entries => {
  visible = entries.at(-1).isIntersecting;
  scheduleMotion();
  activity();
});
watchScene.observe(weather);
reduced.addEventListener('change', refreshMotion);
document.addEventListener('visibilitychange', scheduleMotion);
window.addEventListener('focus', scheduleMotion);
window.addEventListener('blur', scheduleMotion);
window.addEventListener('pointerdown', activity);
window.addEventListener('keydown', activity);
window.addEventListener('pagehide', () => {
  clearTimeout(idleTimer);
  watchScene.disconnect();
  visible = false;
  skyClock.set(0);
});
window.addEventListener('pageshow', () => watchScene.observe(weather));
refreshMotion();

let palette;
function draw() {
  const { theme, color } = document.documentElement.dataset;
  for (const b of document.querySelectorAll('[data-theme-mode]')) {
    b.setAttribute('aria-pressed', String(b.dataset.themeMode === theme));
  }
  const width = window.innerWidth - (small.matches || document.body.classList.contains('compact-rail') ? 0 : 224);
  const aspect = Math.round(100 * width / Math.max(1, window.innerHeight)) / 100;
  if (palette === color + aspect) return;
  palette = color + aspect;
  const scene = byId('landscape');
  terrain = paintLandscape(scene, color === 'dark', aspect);
  weather.width = small.matches ? 864 : 1296;
  weather.height = small.matches ? 600 : 900;
  ctx = weather.getContext('2d');
  ctx.scale(weather.width/1800,weather.height/1250);
  skyClock.repaint();
  for (const art of vistas) {
    art.getContext('2d').drawImage(scene, 650, 548, 1150, 702, 0, 0, art.width, art.height);
  }
}
draw();
let pendingPaint;
window.addEventListener('resize', () => {
  clearTimeout(pendingPaint);
  pendingPaint = setTimeout(draw, 180);
});
new MutationObserver(draw).observe(document.documentElement,
  { attributes: true, attributeFilter: ['data-color','data-theme'] });
for (const [selector, glyph] of [['#dl-add','CalendarPlus'], ['#ws-refresh','RefreshCw'],
  ['#op-refresh','RefreshCw'], ['#cal-h','CalendarRange'], ['#brief-h','Sun'],
  ['#due-h','ListChecks'], ['#oll-h','Cpu'], ['#add-h','CalendarPlus']]) {
  const el = document.querySelector(selector);
  if (el) el.prepend(icon(glyph));
}
rig.drawPipPreview(document.querySelector('.presence-fallback canvas'));
const galleryPip = document.querySelector('.cast-gallery [data-pack=pip] canvas');
if (galleryPip) rig.drawPipPreview(galleryPip);
const enter = el => {
  if (!reduced.matches && !document.hidden) {
    animate(el, { opacity: [.45, 1], transform: ['translateY(5px)', 'translateY(0px)'] },
      { duration: .23, ease: 'easeOut' });
  }
};
const chat = byId('view-ask'), picker = byId('ask-conv'), input = byId('ask-input');
const finder = byId('finder'), query = byId('query'), results = byId('results');
const history = byId('ask-conv-bar');
const tab = name => document.querySelector('#tabs [data-view="' + name + '"]');
const panel = byId('plan-toggle');
function toggle(button, section, open) {
  section.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  if (open) enter(section);
}
function showHistory(open) {
  toggle(byId('history'), history, open);
  if (open) picker.focus();
}
function selectChat(value) {
  if (chat.hidden) tab('ask').click();
  picker.value = value;
  picker.dispatchEvent(new Event('change'));
  showHistory(false);
  input.focus();
}
function fresh() {
  if (chat.hidden) tab('ask').click();
  byId('ask-newchat').click();
  showHistory(false);
}
byId('fresh').onclick = byId('mobile-new').onclick = fresh;
byId('history').onclick = () => showHistory(history.hidden);
picker.addEventListener('change', () => { showHistory(false); input.focus(); });
byId('ask-rename').addEventListener('click', () => { if (picker.value) showHistory(false); });
byId('local-info').onclick = () => {
  byId('ai-status').click();
  requestAnimationFrame(() => {
    const target = byId('s-cloud')?.closest('.check');
    if (target) target.scrollIntoView({block:'center'});
  });
};
byId('rail-toggle').onclick = () => {
  const closed = document.body.classList.toggle('compact-rail');
  byId('rail-toggle').setAttribute('aria-expanded', String(!closed));
  draw();
};
for (const b of document.querySelectorAll('.suggestions button')) {
  b.onclick = () => {
    // Leave text the user already drafted intact. Never auto-submit.
    const prefix = b.dataset.prompt;
    if (!input.value.startsWith(prefix) && prefix.length + input.value.length <= input.maxLength) {
      input.setRangeText(prefix, 0, 0, 'end');
    }
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  };
}
document.addEventListener('DOMContentLoaded', () => {
  const section = byId('planner-panel');
  if (!panel || !section) return;
  panel.hidden = false;
  section.hidden = true;
  panel.onclick = () => {
    toggle(panel, section, section.hidden);
    if (!section.hidden) byId('planner-request').focus();
    else input.focus();
  };
});
function chats() {
  return Array.from(picker.options).filter(o => o.value).map(o => ({
    title: o.label, id: o.value, run: () => selectChat(o.value)
  }));
}
function recent() {
  const list = byId('recent-list'), items = chats().slice(0, 8);
  list.parentElement.hidden = !items.length;
  list.replaceChildren();
  for (const row of items) {
    const b = document.createElement('button');
    const text = document.createElement('span');
    text.textContent = row.title; b.title = row.title;
    b.append(icon('MessageSquare'), text); b.onclick = row.run;
    if (picker.value === row.id) b.setAttribute('aria-current', 'true');
    list.append(b);
  }
  byId('ask-delete').disabled = byId('ask-rename').disabled = !picker.value;
}
new MutationObserver(recent).observe(picker, {childList:true});
picker.addEventListener('change', recent);
recent();
const settings = byId('settings-nav');
for (const [label, id] of [['Setup','health-body'], ['Character','cast-gallery'], ['Memory','about-items'], ['Profile','s-user'],
  ['Voice','s-voice'], ['Privacy','s-screen-mode'], ['Providers','provider-list']]) {
  const field = byId(id);
  if (!field) continue;
  const target = field.closest('section');
  const b = document.createElement('button');
  const symbol = {Character:'MessageSquare', Setup:'Settings', Memory:'BookOpen', Profile:'SquarePen', Voice:'MessageCircle', Privacy:'Shield', Providers:'Cpu'};
  b.append(icon(symbol[label]), document.createTextNode(label));
  b.onclick = () => {
    const section = field.closest('.field,.check') || target;
    section.setAttribute('tabindex', '-1');
    section.focus({preventScroll:true});
    section.scrollIntoView({block:'start'});
  };
  settings.append(b);
}
const keys = document.querySelectorAll('.rail-actions kbd');
if (!/Mac|iPhone|iPad/.test(navigator.platform)) {
  for (const key of keys) key.textContent = key.textContent.replace('⌘', 'Ctrl');
}
function search() {
  const entries = [{title:'New chat', run:fresh},
    ...Array.from(document.querySelectorAll('#tabs button:not([hidden])'),
      b => ({title:b.textContent, run:()=>b.click()})), ...chats()];
  const filter = query.value.toLocaleLowerCase().trim();
  results.replaceChildren();
  for (const item of entries.filter(r => r.title.toLocaleLowerCase().includes(filter))) {
    const b = document.createElement('button');
    const name = document.createElement('span');
    name.textContent = item.title;
    b.append(icon(item.id ? 'MessageSquare' : 'ArrowUpRight'), name, icon('CornerDownLeft'));
    b.onclick = () => { finder.close(); item.run(); };
    results.append(b);
  }
  if (!results.children.length) results.textContent = 'No matching chats or actions.';
}
function openFinder() {
  if (finder.open || byId('tabs').hidden || document.querySelector('.cd-approval-overlay:not([hidden])')) return;
  query.value = ''; search(); finder.showModal(); enter(finder); query.focus();
}
byId('toolbox').onclick = byId('search').onclick = openFinder;
byId('dismiss').onclick = () => finder.close();
query.oninput = search;
finder.addEventListener('keydown', e => {
  const items = [query, ...results.querySelectorAll('button')];
  if (e.key === 'Enter' && e.target === query && !e.isComposing) {
    e.preventDefault(); items[1]?.click();
  }
  if (['ArrowUp','ArrowDown'].includes(e.key)) {
    e.preventDefault();
    const n = items.indexOf(e.target) + (e.key === 'ArrowUp' ? -1 : 1);
    items[(n + items.length) % items.length].focus();
  }
});
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.isComposing || finder.open || byId('tabs').hidden ||
      document.querySelector('.cd-approval-overlay:not([hidden])')) return;
  if (e.key === 'Escape' && !history.hidden && !chat.hidden) {
    showHistory(false); byId('history').focus();
  }
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
  const key = e.key.toLowerCase();
  if (key === 'k' || key === 'n') {
    e.preventDefault();
    if (key === 'k') openFinder(); else fresh();
  }
});
const views = new MutationObserver(records => {
  for (const {target} of records) if (!target.hidden) {
    window.scrollTo(0,0);
    if (target !== chat) {
      showHistory(false);
      if (document.body.classList.contains('compact-rail')) {
        document.body.classList.remove('compact-rail');
        draw();
      }
      byId('rail-toggle').setAttribute('aria-expanded','true');
    }
    enter(target);
  }
});
for (const view of document.querySelectorAll('main.view')) {
  views.observe(view, {attributes:true, attributeFilter:['hidden']});
}
