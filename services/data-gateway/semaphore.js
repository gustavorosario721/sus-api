// Bounds how many upstream requests the gateway runs at once. Waiters queue in arrival
// order and give up after their timeout, so a burst never piles up without limit.
export function createSemaphore(max) {
  const limit = Math.max(1, Math.floor(Number(max)) || 1);
  let active = 0;
  const waiters = [];

  function makeRelease() {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = waiters.shift();
      if (next) next();
      else active -= 1;
    };
  }

  function acquire(timeoutMs) {
    if (active < limit) {
      active += 1;
      return Promise.resolve(makeRelease());
    }
    if (!(timeoutMs > 0)) return Promise.resolve(null);
    return new Promise(resolve => {
      let timer;
      const waiter = () => {
        clearTimeout(timer);
        resolve(makeRelease());
      };
      timer = setTimeout(() => {
        const index = waiters.indexOf(waiter);
        if (index !== -1) waiters.splice(index, 1);
        resolve(null);
      }, timeoutMs);
      waiters.push(waiter);
    });
  }

  return {
    acquire,
    limit,
    get active() { return active; },
    get waiting() { return waiters.length; }
  };
}
