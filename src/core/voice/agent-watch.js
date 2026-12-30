// LiveKit: catches an agent that has stopped hearing. The window's own recognition (display only) tells
// us when the person said something; the agent reports "user speaking" when it hears them. When the
// window heard words and the agent didn't, twice in a row within a minute, the agent is stuck: restart it.
class AgentWatch {
  /** restart(): restarts the agent. now(): the clock (tests pass their own). */
  constructor({ restart, now = Date.now, graceMs = 4000, misses = 2, windowMs = 60000, log = () => {} }) {
    Object.assign(this, { restart, now, graceMs, needed: misses, windowMs, log });
    this.lastHeard = 0;      // the agent last reported the person speaking
    this.misses = [];        // when the window heard words the agent didn't
    this.restartedAt = 0;
  }
  /** The agent reported the person speaking (or stopped). */
  agentHeard() { this.lastHeard = this.now(); this.misses = []; }
  /** graceMs after the window heard words at time t: did the agent hear anything around then? */
  check(t) {
    const now = this.now();
    if (this.lastHeard >= t - 8000) return false;   // it heard them (speech starts before the window's final)
    this.misses = this.misses.filter((m) => now - m < this.windowMs);
    this.misses.push(now);
    this.log(`voice: the window heard words the LiveKit agent didn't (${this.misses.length}/${this.needed})`);
    if (this.misses.length < this.needed || now - this.restartedAt < this.windowMs) return false;
    this.misses = []; this.restartedAt = now;
    this.log('voice: the LiveKit agent stopped hearing: restarting it');
    this.restart();
    return true;
  }
}
module.exports = { AgentWatch };
