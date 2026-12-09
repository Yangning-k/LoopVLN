// Simulation replays of recorded OpenNav-100 episodes, with a guided tour of the recovery episode.
// Episode records and media stay local, including when opened via file://.
(() => {
  const episodes = window.RELAY_DEMOS;
  if (!episodes?.length) return;
  const $ = id => document.getElementById(id);
  const video = $('demo-video');
  const map = $('demo-map');
  const cases = $('demo-cases');
  const events = $('demo-events');
  const localEvents = $('demo-s1-events');
  const speed = $('demo-speed');
  const camera = $('demo-camera');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let episode;
  let selectedDecision = null;
  let pendingStep = null;

  // Stops follow the logged decisions of episode 275 (Fig. 4 of the paper).
  const tours = {
    ep275: [
      {step: 12, s2: 0, title: 'Reading 1 of “walk into bedroom”', text: 'System 2 picks the doorway beside the double closet doors and delegates it with ADVANCE and a pixel target. System 1 executes it in short action chunks from fresh views.'},
      {step: 30, s2: 1, title: 'Blocked: the chunk stops moving', text: 'The fifth chunk reports no motion. The harness interrupts the local task and returns a report, and System 2 retries the same reading once.'},
      {step: 33, s2: 2, title: 'A second stall triggers a survey', text: 'The retry also ends with no motion. After two blocked tries, System 2 calls SURVEY to refresh its views of the surroundings.'},
      {step: 45, s2: 3, title: 'Back to the start, second reading', text: 'System 2 calls BACKTRACK to the start and switches to the other reading of the opening (O2): the bedroom along the landing, beside the stair railing. The harness retraces the recorded path.'},
      {step: 55, s2: 4, title: 'Reading 2 succeeds', text: 'System 2 delegates “walk past hall table along the landing, keeping the railing on your right, then walk into bedroom with the white bed.” System 1 completes it in five chunks and reports DONE.'},
      {step: 85, s2: 6, title: 'Table clock, then left', text: 'After another survey, System 2 sends System 1 to the table clock and the bathroom door threshold. System 1 reports DONE after five chunks.'},
      {step: 114, s2: 8, title: 'Final approach and stop', text: 'After a last survey, System 2 calls ARRIVE with a target on the threshold. The agent stops 0.6 m from the goal after nine System 2 calls (110 s recorded time). On this episode, primitive-action MIP needed 20–26 calls (734–1,096 s) and HarnessVLN 14 calls (698 s).'}
    ]
  };
  let tour = null, tourIndex = 0, tourTarget = null;

  const setText = (id, value) => { $(id).textContent = value; };
  function setPoint(id, point) {
    const marker = $(id);
    marker.setAttribute('cx', point[0]);
    marker.setAttribute('cy', point[1]);
  }
  function svgNode(name, attributes) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
    return node;
  }
  function actionText(actions) {
    const labels = {LEFT: '← Left', RIGHT: '→ Right', FORWARD: '↑ Forward', DONE: '✓ Done', LOST: 'Lost', STOP: 'Stop'};
    return actions.map(action => labels[action] || action).join(' · ');
  }
  function decisionText(event) {
    const args = event.args || {};
    if (event.tool === 'BACKTRACK' && args.target) return `Backtrack to ${args.target.replace(':', ' · opening ')}.`;
    if (event.tool === 'ARRIVE' && !args.view_id) return 'Stop at the current position.';
    if (['CLIMB', 'ARRIVE'].includes(event.tool) && args.view_id) {
      const view = args.view_id === 'current' ? 'the decision-time view' : `survey view ${args.view_id.split('-').at(-1)}`;
      return `${event.tool === 'CLIMB' ? 'Traverse the staircase' : 'Approach, then stop'} · target (${args.x}, ${args.y}) in ${view}.`;
    }
    return event.command;
  }
  function latestAt(items, step, predicate = () => true) {
    let index = -1;
    items.forEach((item, i) => { if (item.step <= step && predicate(item)) index = i; });
    return index;
  }
  function syncReplay(time = video.currentTime) {
    if (pendingStep !== null) return;
    const step = Math.max(0, Math.min(episode.steps, Math.floor(time * episode.fps + .01)));
    if (tourTarget !== null && step >= tourTarget) { const target = tourTarget; tourTarget = null; showStop(target); return; }
    const local = episode.s1Events || [];
    const selected = selectedDecision && (selectedDecision.level === 's2' ? episode.events : local)[selectedDecision.index];
    if (selected?.step !== step) selectedDecision = null;
    let s2Index = latestAt(episode.events, step);
    if (selectedDecision) s2Index = selectedDecision.level === 's2' ? selectedDecision.index : selected.parent;
    const s2 = episode.events[s2Index];
    let s1Index = latestAt(local, step, item => item.parent === s2Index && step <= item.endStep);
    if (selectedDecision?.level === 's1') s1Index = selectedDecision.index;
    const s1 = local[s1Index];

    setText('demo-step', `Step ${step} / ${episode.steps}`);
    const position = episode.path[Math.min(step, episode.path.length - 1)];
    setPoint('demo-position', position);
    setPoint('demo-position-halo', position);
    $('demo-traveled-path').setAttribute('points', episode.path.slice(0, step + 1).map(p => p.join(',')).join(' '));
    [...$('demo-s1-paths').children].forEach((line, i) => {
      const chunk = local[i];
      line.setAttribute('points', step < chunk.step ? '' : episode.path.slice(chunk.step, Math.min(step, chunk.endStep) + 1).map(p => p.join(',')).join(' '));
    });
    for (const [id, items, active] of [['demo-s2-points', episode.events, s2Index], ['demo-s1-points', local, s1Index]]) {
      [...$(id).children].forEach((marker, i) => {
        marker.classList.toggle('is-active', i === active);
        marker.classList.toggle('is-future', items[i].step > step);
        marker.setAttribute('aria-current', String(i === active));
      });
    }
    setText('demo-current-tool', s2 ? `${s2Index + 1} · ${s2.tool}` : 'START');
    setText('demo-current-command', s2 ? decisionText(s2) : 'Observing the starting view.');
    [...events.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === s2Index)));
    [...localEvents.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === s1Index)));
    $('demo-s2-overlay').hidden = !s2;
    if (s2) {
      setText('demo-s2-label', `SYSTEM 2 · ${s2Index + 1} ${s2.tool} · step ${s2.step}`);
      setText('demo-s2-output', decisionText(s2));
    }
    $('demo-s1-overlay').hidden = !s1;
    $('demo-local-current').hidden = !s1;
    if (s1) {
      setText('demo-s1-label', `SYSTEM 1 · chunk ${s1Index + 1} · step ${s1.step}`);
      setText('demo-s1-output', actionText(s1.actions));
      setText('demo-local-label', `Chunk ${s1Index + 1} · steps ${s1.step}–${s1.endStep}`);
      const executed = s1.executedActions.slice(0, Math.max(0, step - s1.step));
      const execution = executed.length ? actionText(executed) : 'none yet';
      const feedback = step >= s1.endStep ? ({done: 'completed', no_motion: 'no motion; execution interrupted', budget: 'action budget reached', abandoned: 'execution interrupted'})[s1.outcome] : null;
      setText('demo-local-output', `Predicted: ${actionText(s1.actions)}. Executed so far: ${execution}.${feedback ? ` Feedback: ${feedback}.` : ''}`);
    }
  }
  function applyPendingSeek() {
    if (pendingStep === null || video.readyState < 1) return;
    // Queue a cold-page click until metadata exists. Never spoof a successful seek.
    video.currentTime = Math.min(pendingStep / episode.fps + .002, video.duration - .01);
  }
  function seekStep(step, decision = null, reveal = false) {
    video.pause();
    tourTarget = null;
    selectedDecision = decision;
    pendingStep = Math.max(0, Math.min(episode.steps, step));
    setText('demo-seek-status', 'Loading the selected frame…');
    applyPendingSeek();
    if (reveal && (camera.getBoundingClientRect().top < 0 || camera.getBoundingClientRect().top > innerHeight * .6)) {
      camera.scrollIntoView({block: 'start', behavior: reduceMotion ? 'instant' : 'smooth'});
    }
  }
  function renderDecisionPoints() {
    const labelPositions = [];
    const local = episode.s1Events || [];
    $('demo-s1-paths').replaceChildren(...local.map(() => svgNode('polyline', {fill: 'none', stroke: '#19988c', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'})));
    for (const [level, items] of [['s1', local], ['s2', episode.events]]) {
      const group = $(`demo-${level}-points`);
      group.replaceChildren();
      items.forEach((item, index) => {
        const [x, y] = episode.path[item.step];
        const label = `${level === 's2' ? 'System 2' : 'System 1'} ${index + 1}: ${level === 's2' ? item.tool : actionText(item.actions)}, step ${item.step}`;
        const marker = svgNode('a', {href: '#demo-camera', class: `demo-map-decision map-${level}`, 'aria-label': label});
        const title = svgNode('title', {}); title.textContent = label; marker.append(title);
        if (level === 's2') {
          // Offset only the numbered labels; connector lines retain the true recorded position.
          const offsets = [[-12, -12], [12, -12], [12, 12], [-12, 12], [0, -24], [24, 0], [0, 24], [-24, 0], [-24, -24], [24, 24]];
          const candidates = offsets.map(([dx, dy]) => [Math.max(9, Math.min(episode.mapWidth - 9, x + dx)), Math.max(9, Math.min(episode.mapHeight - 9, y + dy))]);
          const [lx, ly] = candidates.find(([a, b]) => labelPositions.every(([c, d]) => Math.hypot(a - c, b - d) > 16)) || candidates[0];
          labelPositions.push([lx, ly]);
          marker.append(svgNode('line', {x1: x, y1: y, x2: lx, y2: ly, class: 'decision-connector'}), svgNode('circle', {cx: x, cy: y, r: 2, class: 'decision-origin'}), svgNode('circle', {cx: lx, cy: ly, r: 7, class: 'decision-badge'}));
          const number = svgNode('text', {x: lx, y: ly, dy: '.35em', 'text-anchor': 'middle'}); number.textContent = index + 1; marker.append(number);
        } else {
          marker.append(svgNode('path', {d: `M ${x} ${y - 4} l 4 4 -4 4 -4 -4 Z`, class: 'decision-diamond'}));
        }
        marker.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); seekStep(item.step, {level, index}, true); });
        group.append(marker);
      });
    }
  }

  // Guided tour: each stop seeks and pauses; Continue plays the recording up to the next stop.
  function showStop(step) {
    const stops = tours[episode.id];
    tourIndex = stops.findIndex(s => s.step === step);
    const stop = stops[tourIndex];
    seekStep(stop.step, {level: 's2', index: stop.s2});
    setText('tour-count', `${tourIndex + 1}/${stops.length}`);
    setText('tour-title', stop.title);
    setText('tour-text', stop.text);
    $('tour-prev').disabled = tourIndex === 0;
    $('tour-next').querySelector('span').textContent = tourIndex === stops.length - 1 ? 'Watch to the end' : 'Continue';
  }
  function startTour() {
    tour = tours[episode.id];
    $('demo-tour').hidden = false;
    $('tour-start').hidden = true;
    showStop(tour[0].step);
    $('demo-tour').scrollIntoView({block: 'nearest', behavior: reduceMotion ? 'instant' : 'smooth'});
  }
  function endTour() {
    tour = null; tourTarget = null;
    $('demo-tour').hidden = true;
    $('tour-start').hidden = !tours[episode.id];
  }
  $('tour-start').addEventListener('click', startTour);
  $('tour-exit').addEventListener('click', endTour);
  $('tour-prev').addEventListener('click', () => { if (tour && tourIndex > 0) showStop(tour[tourIndex - 1].step); });
  $('tour-next').addEventListener('click', () => {
    if (!tour) return;
    const next = tour[tourIndex + 1];
    setText('tour-text', next ? 'Playing to the next decision…' : 'Playing to the end of the episode.');
    tourTarget = next ? next.step : null;
    video.play().catch(() => {});
  });

  function selectEpisode(index) {
    video.pause();
    episode = episodes[index];
    selectedDecision = null;
    pendingStep = null;
    endTour();
    setText('demo-seek-status', '');
    [...cases.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    setText('demo-title', episode.title);
    setText('demo-tag', `${episode.tag} · ${episode.dataset} episode ${episode.episode}`);
    setText('demo-instruction', episode.instruction);
    setText('demo-outcome', episode.success ? '✓ Goal reached' : 'Goal not reached');
    setText('demo-count', `${episode.steps} steps · ${episode.calls} System 2 calls · ${episode.s1Events?.length || 0} System 1 chunks`);
    setText('demo-s1-count', `(${episode.s1Events?.length || 0})`);
    video.poster = episode.poster;
    video.setAttribute('aria-label', `${episode.title}: recorded simulation trajectory`);
    video.replaceChildren();
    for (const [src, type] of [[episode.video, 'video/webm'], [episode.mp4, 'video/mp4']]) {
      const source = document.createElement('source'); source.src = src; source.type = type; video.append(source);
    }
    $('demo-error').hidden = true;
    $('demo-download').href = episode.mp4;
    video.load();
    map.setAttribute('viewBox', `0 0 ${episode.mapWidth} ${episode.mapHeight}`);
    const mapImage = $('demo-map-image');
    mapImage.setAttribute('href', episode.map); mapImage.setAttribute('width', episode.mapWidth); mapImage.setAttribute('height', episode.mapHeight);
    $('demo-full-path').setAttribute('points', episode.path.map(p => p.join(',')).join(' '));
    setPoint('demo-start', episode.path[0]); setPoint('demo-goal', episode.goal); setPoint('demo-goal-center', episode.goal);
    for (const [level, items, container] of [['s2', episode.events, events], ['s1', episode.s1Events || [], localEvents]]) {
      container.replaceChildren();
      items.forEach((item, i) => {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'chip';
        button.setAttribute('aria-label', `${level === 's2' ? 'System 2' : 'System 1'} decision ${i + 1}: ${level === 's2' ? item.tool : actionText(item.actions)}, step ${item.step}`);
        const label = document.createElement('span'); label.textContent = `${i + 1} · ${level === 's2' ? item.tool : (item.actions.includes('DONE') ? 'DONE' : 'CHUNK')}`;
        const step = document.createElement('small'); step.textContent = `step ${item.step}`; button.append(label, step);
        button.addEventListener('click', () => seekStep(item.step, {level, index: i}, true)); container.append(button);
      });
    }
    renderDecisionPoints();
    syncReplay(0);
  }
  episodes.forEach((item, index) => {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'sim-case';
    const image = document.createElement('img'); image.src = item.poster; image.alt = ''; image.loading = 'lazy';
    const copy = document.createElement('span');
    const tag = document.createElement('small'); tag.textContent = item.tag + (tours[item.id] ? ' · guided tour' : '');
    const title = document.createElement('b'); title.textContent = item.title; copy.append(tag, title);
    button.append(image, copy); button.addEventListener('click', () => selectEpisode(index)); cases.append(button);
  });
  video.addEventListener('loadedmetadata', () => { video.playbackRate = Number(speed.value); applyPendingSeek(); if (pendingStep === null) syncReplay(); });
  video.addEventListener('seeked', () => {
    const requested = pendingStep;
    pendingStep = null;
    const matched = requested === null || Math.abs(video.currentTime * episode.fps - requested) < .5;
    setText('demo-seek-status', matched ? '' : 'The video could not seek. Reload the page using the local preview server.');
    syncReplay();
  });
  video.addEventListener('timeupdate', () => { if (!video.requestVideoFrameCallback || video.paused) syncReplay(); });
  if (video.requestVideoFrameCallback) {
    const onFrame = (_, frame) => { syncReplay(frame.mediaTime); video.requestVideoFrameCallback(onFrame); };
    video.requestVideoFrameCallback(onFrame);
  }
  // A failed WebM source falls through to the MP4; report only when no source can play.
  video.addEventListener('error', () => setTimeout(() => {
    if (!video.error && video.networkState !== HTMLMediaElement.NETWORK_NO_SOURCE) return;
    pendingStep = null; setText('demo-seek-status', ''); $('demo-error').hidden = false;
  }), true);
  speed.addEventListener('change', () => { video.playbackRate = Number(speed.value); });
  $('demo-replay').addEventListener('click', () => {
    seekStep(0);
    video.play().catch(error => { if (error.name !== 'AbortError') $('demo-error').hidden = false; });
  });
  const fullscreen = $('demo-fullscreen');
  fullscreen.hidden = !document.fullscreenEnabled;
  fullscreen.addEventListener('click', () => {
    const frame = $('demo-frame');
    (document.fullscreenElement ? document.exitFullscreen() : frame.requestFullscreen()).catch(() => {});
  });
  map.addEventListener('click', event => {
    const point = map.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
    const local = point.matrixTransform(map.getScreenCTM().inverse());
    let nearest = 0, distance = Infinity;
    episode.path.forEach(([x, y], index) => { const next = (x - local.x) ** 2 + (y - local.y) ** 2; if (next < distance) { distance = next; nearest = index; } });
    seekStep(nearest);
  });
  selectEpisode(0);
})();
