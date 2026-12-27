const normalDelay = 900;
const maximumDelay = 15_000;

export function pollQueue<T>(
  load: () => Promise<T>,
  onData: (data: T) => void,
  onError: (error: unknown) => void,
) {
  let active = true;
  let delay = normalDelay;
  let timer: ReturnType<typeof setTimeout>;

  async function poll() {
    try {
      const data = await load();
      if (active) onData(data);
      delay = normalDelay;
    } catch (error) {
      delay = Math.min(delay * 2, maximumDelay);
      if (active) onError(error);
    } finally {
      if (active) timer = setTimeout(poll, delay);
    }
  }

  void poll();
  return () => {
    active = false;
    clearTimeout(timer);
  };
}
