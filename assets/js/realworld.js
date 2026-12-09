// Real-robot hero. Watch mode autoplays the recordings; explore mode replays the logged decisions in place.
// All replay data are recorded evidence. Playback never calls a model.
(() => {
  const data = window.RELAY_REALWORLD;
  const root = document.getElementById('rw');
  if (!data?.cases?.length || !root) return;
  const byId = id => document.getElementById(`rw-${id}`);
  const text = (id, value) => { byId(id).textContent = value; };
  const video = byId('video');
  const observation = byId('observation-image');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const icon = id => `<svg class="icon" aria-hidden="true"><use href="#${id}"/></svg>`;
  const clock = seconds => {
    const s = Math.max(0, Math.round(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  const eventClock = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
  const actionText = actions => (actions || []).map(a => ({FORWARD: '↑ Forward', LEFT: '← Left', RIGHT: '→ Right', DONE: '✓ Done', LOST: 'Lost'})[a] || a).join(' · ');
  const routes = {meeting: 'Plant → orange stool', storage: 'Box → chair → trash can', corridor: 'Door → black bin'};
  const stories = {
    meeting: 'System 2 names the next landmark. System 1 keeps executing with fresh observations, including the final approach after ARRIVE.',
    storage: 'Follow the yellow boxes, white chair, and black bin. A SURVEY refreshes the views before System 2 issues a revised approach.',
    corridor: 'Reach the door, survey the surroundings, then turn toward the bin. One high-level objective spans several local action chunks.'
  };
  let trial, exploring = false, selected = null, pending = null, filter = 'all', previousElapsed = null, displayed = null, project;

  const svg = (tag, attrs) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  };
  const eventCommand = e => e.command || (e.action === 'SURVEY' ? 'Look around to refresh the available views.' : e.action === 'ARRIVE' ? 'Confirm the destination and complete any final approach.' : e.action);
  const videoTime = e => (e.elapsed + trial.offsetSeconds) / trial.speed;
  function currentElapsed(mediaTime = video.currentTime) {
    return Math.max(0, Math.min(Math.max(trial.activeSeconds, trial.receipts.at(-1)?.elapsed || 0), mediaTime * trial.speed - trial.offsetSeconds));
  }
  function feedbackText(receipt) {
    const status = {completed: 'Completed', detour_budget: 'Local detour budget reached', blocked: 'Motion blocked', timeout: 'Execution timed out', done: 'Local task completed'}[receipt.status] || receipt.status.replaceAll('_', ' ');
    return `${clock(receipt.elapsed)} · ${receipt.operation === 'scan' ? 'Survey' : 'Local execution'}: ${status.toLowerCase()}${receipt.blocked ? ' · obstruction reported' : ''}${receipt.movedM > 0 ? ` · ${receipt.movedM.toFixed(2)} m reported travel` : ''}.`;
  }

  function placeTarget() {
    const e = displayed === null ? null : trial.events[displayed];
    const marker = byId('target');
    marker.hidden = !e?.anchor || !observation.complete || !observation.naturalWidth;
    if (marker.hidden) return;
    const box = observation.getBoundingClientRect();
    const [w, h] = e.imageSize || [observation.naturalWidth, observation.naturalHeight];
    const scale = Math.min(box.width / w, box.height / h);
    marker.style.left = `${(box.width - w * scale) / 2 + e.anchor[0] * scale}px`;
    marker.style.top = `${(box.height - h * scale) / 2 + e.anchor[1] * scale}px`;
  }
  function displayObservation(index) {
    if (displayed === index) return;
    displayed = index;
    const e = index === null ? null : trial.events[index];
    observation.style.visibility = e ? 'visible' : 'hidden';
    byId('view-output').classList.toggle('is-s1', e?.layer === 'S1');
    byId('target').hidden = true;
    if (!e) {
      text('view-label', 'Robot observation');
      text('frame-clock', '');
      text('view-decision', 'Initial survey');
      text('view-action', `First saved decision at ${clock(trial.events[0].elapsed)}.`);
      text('frame-note', 'Select a decision on the timeline to inspect its saved observation.');
      return;
    }
    observation.src = e.image;
    observation.alt = `${trial.title}, ${e.id}: ${e.layer === 'S2' ? 'saved reference view' : 'observation at decision receipt'}${e.privacyMasked ? '; people and other robots pixelated for privacy' : ''}`;
    text('view-label', e.layer === 'S2' ? 'System 2 · saved reference view' : 'System 1 · observation at receipt');
    text('frame-clock', `view at ${clock(e.frameElapsed ?? e.elapsed)}`);
    text('view-decision', `${e.id} · ${e.layer === 'S2' ? e.action : 'ACTION CHUNK'} · ${eventClock(e.elapsed)}`);
    text('view-action', e.layer === 'S2' ? eventCommand(e) : actionText(e.actions || e.action.split(' ')));
    text('frame-note', (e.layer === 'S2' ? `Saved view attached to System 2${e.view ? ` (${e.view})` : ''}; it may precede the decision.` : 'Observation when the prediction was received; the exact System 1 input is not logged.') + (e.privacyMasked ? ' People and other robots are pixelated for privacy.' : ''));
    if (observation.complete) placeTarget();
  }

  function line(points) { return points.map((p, i) => `${i ? 'L' : 'M'}${project(p).join(',')}`).join(' '); }
  function render(mediaTime = video.currentTime) {
    if (pending || !trial || !exploring) return;
    const elapsed = currentElapsed(mediaTime);
    let latest = -1;
    trial.events.forEach((e, i) => { if (e.elapsed <= elapsed + .12) latest = i; });
    if (selected !== null && (!video.paused || Math.abs(trial.events[selected].elapsed - elapsed) > .7)) selected = null;
    const index = selected ?? latest;
    let s2 = null, s1 = null;
    trial.events.slice(0, index + 1).forEach(e => { if (e.layer === 'S2') { s2 = e; s1 = null; } else s1 = e; });
    const finalApproach = s2?.action === 'ARRIVE' && trial.events.some(e => e.layer === 'S1' && e.parentS2 === s2.id);
    text('s2-tool', s2 ? `${s2.id} · ${s2.action}${finalApproach ? ' / final approach' : ''}` : 'Initial survey');
    text('s2-command', s2 ? eventCommand(s2) : 'Observing the surroundings before issuing a local objective.');
    text('s1-action', s1 ? actionText(s1.actions || s1.action.split(' ')) : 'Waiting for a local task');
    text('s1-command', s1 ? `${s1.id} · ${s1.command || 'Execute the current local objective.'}` : 'System 1 predictions appear after System 2 delegates a local task.');
    const feedback = trial.receipts.filter(f => f.elapsed <= elapsed).at(-1);
    text('feedback', feedback ? feedbackText(feedback) : 'No execution outcome has been reported yet.');
    text('elapsed', `${clock(elapsed)} / ${clock(trial.activeSeconds)}`);
    text('video-badge', s2 ? `${s2.id} · ${s2.action}` : 'Initial survey');
    byId('progress-bar').style.width = `${Math.min(100, mediaTime / trial.duration * 100)}%`;
    const traveled = trial.path.filter(p => p.elapsed <= elapsed);
    const [x, y] = project(traveled.at(-1) || trial.path[0]);
    byId('position').setAttribute('cx', x);
    byId('position').setAttribute('cy', y);
    byId('progress').setAttribute('d', line(traveled));
    for (const item of [...byId('track').querySelectorAll('.tk'), ...byId('markers').children]) {
      const i = Number(item.dataset.index);
      if (item.tagName.toLowerCase() === 'button') item.setAttribute('aria-pressed', String(i === index));
      else item.setAttribute('aria-current', String(i === index));
      item.classList.toggle('is-active', i === index);
      item.classList.toggle('is-future', trial.events[i].elapsed > elapsed);
    }
    byId('prev').disabled = !trial.events.some((e, i) => i < index && (filter === 'all' || e.layer === filter));
    byId('next').disabled = !trial.events.some((e, i) => i > index && (filter === 'all' || e.layer === filter));
    displayObservation(index >= 0 ? index : null);
    if (!video.paused && byId('pause-s2').checked && previousElapsed !== null && elapsed > previousElapsed) {
      const crossed = trial.events.findIndex(e => e.layer === 'S2' && e.elapsed > previousElapsed + .0001 && e.elapsed <= elapsed);
      if (crossed >= 0) { seekDecision(crossed); return; }
    }
    previousElapsed = Math.max(previousElapsed ?? elapsed, elapsed);
  }

  function applySeek() {
    if (!pending || video.readyState < 1) return;
    const time = Math.max(0, Math.min(video.duration - .04, (pending.elapsed + trial.offsetSeconds) / trial.speed));
    if (Math.abs(video.currentTime - time) < .005 && !video.seeking && video.readyState >= 2) {
      pending = null; text('seek-status', ''); render();
    } else video.currentTime = time;
  }
  function seek(elapsed, index = null) {
    video.pause(); selected = index; pending = {elapsed}; previousElapsed = elapsed;
    text('seek-status', 'Loading the selected frame…'); applySeek();
  }
  function seekDecision(index) { seek(trial.events[index].elapsed, index); }
  function stepDecision(direction) {
    const current = selected ?? displayed ?? -1;
    const choices = trial.events.map((e, i) => ({e, i})).filter(({e, i}) => (filter === 'all' || e.layer === filter) && (direction > 0 ? i > current : i < current));
    const choice = direction > 0 ? choices[0] : choices.at(-1);
    if (choice) seekDecision(choice.i);
  }

  function drawMap() {
    const obstacles = (trial.obstacleMap?.occupied || []).map(([x, y]) => ({x, y}));
    // Fit the traveled route; distant depth samples are clipped by the viewport.
    const xs = trial.path.map(p => p.x), ys = trial.path.map(p => p.y);
    const minX = Math.min(...xs), minY = Math.min(...ys), width = Math.max(...xs) - minX, height = Math.max(...ys) - minY;
    const scale = Math.min(300 / Math.max(width, .1), 200 / Math.max(height, .1));
    project = p => [30 + (300 - width * scale) / 2 + (p.x - minX) * scale, 230 - (200 - height * scale) / 2 - (p.y - minY) * scale];
    const cell = Math.max(.5, (trial.obstacleMap?.resolution || .1) * scale);
    byId('obstacles').setAttribute('d', obstacles.map(p => { const [x, y] = project(p); return `M${x.toFixed(2)},${y.toFixed(2)}h${cell.toFixed(2)}v${cell.toFixed(2)}h-${cell.toFixed(2)}Z`; }).join(''));
    byId('route').setAttribute('d', line(trial.path));
    const markers = byId('markers'); markers.replaceChildren();
    const labels = [];
    trial.events.forEach((e, i) => {
      const p = e.pose ? {x: e.pose[0], y: e.pose[1]} : trial.path.reduce((a, b) => Math.abs(a.elapsed - e.elapsed) < Math.abs(b.elapsed - e.elapsed) ? a : b);
      const [x, y] = project(p);
      const marker = svg('a', {href: '#rw-video-frame', class: `rw-map-node node-${e.layer.toLowerCase()}`, 'aria-label': `${e.id}: ${e.action}, ${clock(e.elapsed)}`, 'data-index': i});
      if (e.layer === 'S2') {
        const candidates = [[12, -14], [-12, -14], [14, 14], [-14, 14], [0, -30], [30, 0], [-30, 0], [0, 30]].map(([dx, dy]) => [Math.max(10, Math.min(350, x + dx)), Math.max(10, Math.min(250, y + dy))]);
        const [lx, ly] = candidates.find(([a, b]) => labels.every(([c, d]) => Math.hypot(a - c, b - d) > 19)) || candidates[0]; labels.push([lx, ly]);
        marker.append(svg('line', {x1: x, y1: y, x2: lx, y2: ly}), svg('circle', {cx: x, cy: y, r: 2}), svg('circle', {cx: lx, cy: ly, r: 9}));
        const n = svg('text', {x: lx, y: ly, dy: '.35em', 'text-anchor': 'middle'}); n.textContent = Number(e.id.split('-').at(-1)); marker.append(n);
      } else marker.append(svg('path', {d: `M${x},${y - 5}l5,5 -5,5 -5,-5Z`}));
      marker.addEventListener('click', ev => { ev.preventDefault(); seekDecision(i); });
      markers.append(marker);
    });
  }
  function drawTrack() {
    const track = byId('track');
    track.querySelectorAll('.tk').forEach(n => n.remove());
    trial.events.forEach((e, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = `tk ${e.layer.toLowerCase()}`; b.dataset.index = i;
      b.style.left = `${Math.min(100, Math.max(0, videoTime(e) / trial.duration * 100))}%`;
      const label = `${e.id} · ${e.layer === 'S2' ? e.action : actionText(e.actions)} · ${eventClock(e.elapsed)}`;
      b.setAttribute('aria-label', label); b.title = label; b.setAttribute('aria-pressed', 'false');
      if (e.layer === 'S2') b.textContent = Number(e.id.split('-').at(-1));
      b.hidden = filter !== 'all' && e.layer !== filter;
      b.addEventListener('click', () => seekDecision(i));
      track.append(b);
    });
  }

  function loadVideo() {
    video.poster = trial.poster;
    video.replaceChildren();
    for (const [src, type] of [[trial.webm, 'video/webm'], [trial.video, 'video/mp4']]) {
      if (!src) continue;
      const source = document.createElement('source'); source.src = src; source.type = type; video.append(source);
    }
    byId('error').hidden = true; byId('download').href = trial.video; text('seek-status', '');
    video.load();
  }
  function selectCase(index) {
    trial = data.cases[index]; selected = null; pending = null; previousElapsed = null; displayed = -1;
    byId('cases').querySelectorAll('.hm-tab').forEach((b, i) => b.setAttribute('aria-selected', String(i === index)));
    text('instruction', trial.instruction);
    text('story', stories[trial.id] || '');
    text('alignment-note', `${trial.alignment?.note || 'Video-to-log alignment is approximate.'} Decision times refer to the original experiment clock.`);
    byId('stats').innerHTML = `<li class="s2"><b>${trial.events.filter(e => e.layer === 'S2').length}</b> System 2 decisions</li><li class="s1"><b>${trial.events.filter(e => e.layer === 'S1').length}</b> System 1 chunks</li><li>Stopped <b>${trial.terminalErrorM.toFixed(1)} m</b> from the goal</li>`;
    loadVideo();
    drawMap(); drawTrack();
    if (exploring) { video.loop = false; seek(0); if (!reduceMotion) video.play().catch(() => {}); }
    else { video.loop = true; if (!reduceMotion) video.play().catch(() => {}); }
  }
  function setExploring(open) {
    exploring = open;
    root.classList.toggle('is-exploring', open);
    byId('explore').setAttribute('aria-expanded', String(open));
    byId('explore').querySelector('span').textContent = open ? 'Hide the decisions' : 'Explore the decisions';
    byId('panel').hidden = !open; byId('obs').hidden = !open;
    video.loop = !open;
    if (open) {
      video.playbackRate = Number(byId('speed').value);
      previousElapsed = currentElapsed(); displayed = -1; render();
    } else {
      video.playbackRate = 1; text('video-badge', 'Unitree G1 · real world · 5× speed'); text('seek-status', '');
      pending = null; selected = null;
      if (!reduceMotion && video.paused) video.play().catch(() => {});
    }
  }

  byId('cases').append(...data.cases.map((item, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'hm-tab'; b.setAttribute('role', 'tab');
    b.innerHTML = `<b>${item.title}</b><span>${routes[item.id] || item.trial}</span>`;
    b.addEventListener('click', () => selectCase(i));
    return b;
  }));
  byId('explore').addEventListener('click', () => setExploring(!exploring));
  const toggle = byId('toggle');
  const paintToggle = () => { toggle.innerHTML = icon(video.paused ? 'i-play' : 'i-pause'); toggle.setAttribute('aria-label', video.paused ? 'Play video' : 'Pause video'); };
  toggle.addEventListener('click', () => { video.paused ? video.play().catch(() => {}) : video.pause(); });
  video.addEventListener('play', paintToggle); video.addEventListener('pause', paintToggle);
  byId('speed').addEventListener('change', () => { if (exploring) video.playbackRate = Number(byId('speed').value); render(); });
  byId('replay').addEventListener('click', () => { seek(0); video.play().catch(() => {}); });
  byId('prev').addEventListener('click', () => stepDecision(-1));
  byId('next').addEventListener('click', () => stepDecision(1));
  root.querySelectorAll('[data-rw-filter]').forEach(button => button.addEventListener('click', () => {
    filter = button.dataset.rwFilter;
    root.querySelectorAll('[data-rw-filter]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
    byId('track').querySelectorAll('.tk').forEach(b => { b.hidden = filter !== 'all' && trial.events[b.dataset.index].layer !== filter; });
    render();
  }));
  video.addEventListener('loadedmetadata', () => { video.playbackRate = exploring ? Number(byId('speed').value) : 1; applySeek(); });
  video.addEventListener('loadeddata', applySeek);
  video.addEventListener('seeked', () => {
    if (pending) {
      const expected = Math.max(0, Math.min(video.duration - .04, (pending.elapsed + trial.offsetSeconds) / trial.speed));
      text('seek-status', Math.abs(video.currentTime - expected) < .15 ? '' : 'The video did not reach the requested frame. Please reload the page.');
    }
    pending = null; previousElapsed = currentElapsed(); render();
  });
  video.addEventListener('timeupdate', () => { if (!video.requestVideoFrameCallback || video.paused) render(); });
  if (video.requestVideoFrameCallback) {
    const onFrame = (_, frame) => { render(frame.mediaTime); video.requestVideoFrameCallback(onFrame); };
    video.requestVideoFrameCallback(onFrame);
  }
  // A failed WebM source falls through to the MP4; report only when no source can play.
  video.addEventListener('error', () => setTimeout(() => {
    if (!video.error && video.networkState !== HTMLMediaElement.NETWORK_NO_SOURCE) return;
    pending = null; text('seek-status', ''); byId('error').hidden = false;
  }), true);
  observation.addEventListener('load', placeTarget);
  window.addEventListener('resize', placeTarget);
  byId('fullscreen').hidden = !document.fullscreenEnabled;
  byId('fullscreen').addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : byId('video-frame').requestFullscreen()).catch(() => {}));
  // Pause the hero when it scrolls out of view in watch mode, and resume when it returns.
  if ('IntersectionObserver' in window && !reduceMotion) {
    new IntersectionObserver(([entry]) => {
      if (exploring) return;
      if (entry.isIntersecting) video.play().catch(() => {}); else video.pause();
    }, {threshold: .15}).observe(byId('video-frame'));
  }
  if (reduceMotion) video.removeAttribute('autoplay');
  paintToggle();
  selectCase(0);
  // Scene cards in the Results section play their trial here.
  document.querySelectorAll('[data-rw-case]').forEach(link => link.addEventListener('click', ev => {
    const index = data.cases.findIndex(item => item.id === link.dataset.rwCase);
    if (index < 0) return;
    ev.preventDefault();
    selectCase(index);
    root.scrollIntoView({behavior: reduceMotion ? 'auto' : 'smooth', block: 'start'});
  }));
})();
