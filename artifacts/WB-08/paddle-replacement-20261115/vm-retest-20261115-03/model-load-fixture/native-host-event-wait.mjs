export async function waitForHostEvent({ events, name, timeoutMs, pollMs, terminate = () => {} }) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const event = events.find(item => item.event === name);
    if (event) return event;
    if (!['failed', 'exited', 'cleaned'].includes(name) && events.some(item => item.event === 'failed')) {
      throw new Error(JSON.stringify(events));
    }
    await new Promise(resolve => setTimeout(resolve, pollMs));
  }
  terminate();
  throw new Error(`Timeout ${name} ${JSON.stringify(events)}`);
}
