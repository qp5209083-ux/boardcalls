const samples = Object.create(null);
const MAX_SAMPLES = 500;

function now() { return typeof performance !== "undefined" ? performance.now() : Date.now(); }

export function mark(label) {
  samples[label] = now();
}

export function measure(label, extra = null) {
  const started = samples[label];
  if (!started) return 0;
  const duration = now() - started;
  delete samples[label];
  const event = { label, durationMs: Math.round(duration * 100) / 100, timestamp: Date.now(), ...(extra || {}) };
  if (typeof duration >= 40) {
    console.warn("BoardCalls perf: slow operation", event);
  }
  record(event);
  return duration;
}

const recent = [];
function record(event) {
  recent.push(event);
  if (recent.length > MAX_SAMPLES) recent.splice(0, recent.length - MAX_SAMPLES);
}

export function flush() {
  const copy = [...recent];
  recent.length = 0;
  return copy;
}

export function recentSamples(count = 20) {
  return recent.slice(-count);
}
