// Temporary listening test. Plays the pieces of a sentence back to back with the Web Audio clock, the way the game will.
const ENDPOINT = 'https://uczbqvxdhlnjatgqoynf.supabase.co/functions/v1/voice-samples';
const ctx = new (window.AudioContext || window.webkitAudioContext)();
const decoded = new Map();

async function load(url) {
  if (!decoded.has(url)) {
    const bytes = await (await fetch(url)).arrayBuffer();
    decoded.set(url, await ctx.decodeAudioData(bytes));
  }
  return decoded.get(url);
}

// Skips the silence at the start and end of a clip, keeping a few milliseconds.
function speechBounds(buffer) {
  const data = buffer.getChannelData(0);
  const threshold = 0.01;
  let start = 0;
  let end = data.length - 1;
  while (start < end && Math.abs(data[start]) < threshold) start++;
  while (end > start && Math.abs(data[end]) < threshold) end--;
  const pad = Math.floor(buffer.sampleRate * 0.02);
  start = Math.max(0, start - pad);
  end = Math.min(data.length - 1, end + pad);
  return { offset: start / buffer.sampleRate, duration: (end - start) / buffer.sampleRate };
}

async function play(urls, trim) {
  await ctx.resume();
  const buffers = await Promise.all(urls.map(load));
  const gap = Number(document.getElementById('gap').value) / 1000;
  let when = ctx.currentTime + 0.05;
  for (const buffer of buffers) {
    const { offset, duration } = trim ? speechBounds(buffer) : { offset: 0, duration: buffer.duration };
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(when, offset, duration);
    when += duration + gap;
  }
}

function render(data) {
  const root = document.getElementById('groups');
  for (const group of data.groups) {
    const section = document.createElement('section');
    const title = document.createElement('h2');
    title.textContent = group.title;
    section.appendChild(title);
    for (const line of group.lines) {
      const row = document.createElement('div');
      row.className = 'line';
      const label = document.createElement('div');
      label.className = 'label';
      label.textContent = line.label;
      row.appendChild(label);
      const pieces = line.pieces.filter(Boolean);
      if (pieces.length > 0 && pieces.length === line.pieces.length) {
        const joined = document.createElement('button');
        joined.textContent = '▶ Joined';
        joined.addEventListener('click', () => play(pieces, true));
        row.appendChild(joined);
      }
      if (line.whole) {
        const whole = document.createElement('button');
        whole.className = pieces.length ? 'alt' : '';
        whole.textContent = pieces.length ? '▶ Whole' : '▶ Play';
        whole.addEventListener('click', () => play([line.whole], false));
        row.appendChild(whole);
      }
      section.appendChild(row);
    }
    root.appendChild(section);
  }
}

document.getElementById('gap').addEventListener('input', (e) => {
  document.getElementById('gapValue').textContent = e.target.value;
});

fetch(ENDPOINT)
  .then((r) => r.json())
  .then((data) => {
    if (data.error) throw new Error(data.error);
    document.getElementById('status').textContent = 'Ready. Tap a button to listen.';
    if (data.errors && data.errors.length) document.getElementById('errors').textContent = 'Some clips failed:\n' + data.errors.join('\n');
    render(data);
  })
  .catch((err) => {
    document.getElementById('status').textContent = 'Could not load the samples.';
    document.getElementById('errors').textContent = String(err && err.message ? err.message : err);
  });
