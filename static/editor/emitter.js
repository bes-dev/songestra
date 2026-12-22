export function emitter() {
  const listeners = [];
  return {
    on: (listener) => listeners.push(listener),
    emit: (...args) => listeners.forEach((listener) => listener(...args)),
  };
}
