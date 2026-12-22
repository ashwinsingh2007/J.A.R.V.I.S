// Wake-word and turn-taking logic on top of the transcript stream.
//
// Asleep: only "Jarvis, wake up" (or "wake up, Jarvis") does anything. The name is the assistant's
// (cfg.wakeWords): JARVIS, FRIDAY, KAREN, EDITH or VISION.
// Awake (conversation mode): every utterance is a command. It is sent after
// a pause, sooner when it ends with "over", later when the last word sounds
// unfinished ("and…").
//
// The pause: with smart end of speech (cfg.endOfSpeech 'smart', see turn.js) a short silence asks an
// on-device model whether the user has finished; yes sends at once, no keeps listening (a thinking
// pause), up to SMART_MAX_S, or pauseGraceSeconds after a word like "and". Without the model, or
// with 'timer', it is a fixed commandSilenceSeconds. "Over" mode is the same either way.
//
// events: 'wake' (byName), 'partial' (text), 'command' (text)
const EventEmitter = require('events');
const { log } = require('./util');

const WAKE_PHRASES = ['wake up', 'wakeup', 'wake', 'back up', 'backup', 'wake-up', 'walk up', 'make up', 'makeup', 'wake-up call', 'wakey', 'start listening', 'listen up', 'are you awake', 'you up'];
const SLEEP_PHRASES = ['sleep', 'go to sleep', 'sleep now', 'stop listening', 'that will be all', "that'll be all", 'dismissed'];
const STANDBY_PHRASES = ['standby', 'stand by', 'go to standby', 'on standby', 'mute', 'mute yourself'];
// Said on their own, these act without "over".
const CONTROL_WORDS = new Set([...SLEEP_PHRASES, ...STANDBY_PHRASES, 'stop', 'wait', 'cancel', 'hold on', 'never mind', 'shut up', 'quiet', 'enough']);
const HANGING = new Set(['and', 'or', 'but', 'so', 'then', 'like', 'um', 'uh', 'to', 'the', 'a', 'an', 'of', 'for', 'with', 'in', 'on', 'at', 'is', 'are', 'can', 'could', 'please', 'i', 'you', 'it', 'that', 'this', 'my', 'me', 'if', 'when', 'also', 'just', 'okay', 'ok']);

// Smart end of speech: first ask after this much quiet; ask again this often while the model hears a
// pause for thought; give up waiting after SMART_MAX_S (more after "and…").
const SMART_FIRST_MS = 350;
const SMART_RECHECK_MS = 500;
const SMART_MAX_S = 3;
const SMART_P = 0.5;
// After the voice stops, the recogniser needs a moment to send its last words. Measured with Apple's instant
// dictation on real recordings: the last word arrives up to 0.7 s after the voice stops, and a soft ending
// ("…savings") is quieter than the threshold, so 1 s. The accurate analyzer updates about once a second,
// and the cloud adds a round trip.
const SETTLE_S = { instant: 1.0, accurate: 1.5, elevenlabs: 1.1 };
const NOISE_S = 2;              // sound but no new words for this long: background noise, not speech

const PUNCT = /[\s.,!?;:'"()\-]+/g;
const trimPunct = (s) => s.replace(/^[\s.,!?;:'"()\-]+|[\s.,!?;:'"()\-]+$/g, '');

/** "make up, but…" → matches "make up". Phrase equal, prefix or suffix. */
function matches(text, phrases) {
  const t = text.toLowerCase().replace(/[^\w\s'-]/g, ' ').split(/\s+/).filter(Boolean).join(' ');
  return phrases.some((p) => t === p || t.startsWith(p + ' ') || t.endsWith(' ' + p));
}

const FILLER = new Set(['jarvis', 'friday', 'karen', 'edith', 'vision', 'please', 'now', 'ok', 'okay', 'alright', 'thanks', 'thank', 'you']);

/**
 * Is this utterance the command? The whole utterance can be the phrase, give or take "Jarvis", "please",
 * "now" and the like. A phrase of two or more words also counts at the end of a sentence ("…and go to
 * sleep"), but a single word only counts on its own, so "I couldn't sleep" doesn't put JARVIS to sleep.
 */
function isCommand(text, phrases) {
  const words = text.toLowerCase().replace(/[^\w\s'-]/g, ' ').split(/\s+/).filter(Boolean);
  let a = 0, b = words.length;
  while (a < b && FILLER.has(words[a])) a++;
  while (b > a && FILLER.has(words[b - 1])) b--;
  const core = words.slice(a, b).join(' ');
  return phrases.some((p) => core === p || (p.includes(' ') && core.endsWith(' ' + p) && b - a <= 16));
}

/** Does the recogniser's new text go on from its last (same first word), rather than start afresh? */
function continues(before, after) {
  const first = (t) => t.trim().split(/\s+/)[0].replace(/[^\w']/g, '');
  return first(before) === first(after);
}

function stripEndWord(command, endWords) {
  const t = trimPunct(command.toLowerCase());
  for (const w of endWords) if (t === w || t.endsWith(' ' + w)) return trimPunct(t.slice(0, t.length - w.length));
  return null;
}

class Wake extends EventEmitter {
  constructor(cfg, ears, turn = null) {
    super();
    this.cfg = cfg;
    this.ears = ears;
    this.turn = turn;
    this.conversationMode = false;
    this._speaking = false;
    this.muted = false;
    this.armedAt = null;
    this.prefixLen = 0;
    this.lastText = '';
    this.carry = '';          // text from a recognition task that ended mid-command
    this.lastFresh = '';      // the recogniser's own text, without the carry
    this.lastChange = Date.now();
    this.timer = null;
    this.setNames();
    ears.on('text', (t, f) => this.handle(t, f));
    ears.on('restarted', () => this.taskRestarted());
  }

  /** The assistant's name, and its mishearings, from cfg.wakeWords, plus any guest names (setGuests).
   *  Called again when another assistant takes over. */
  setNames() {
    const words = [...this.cfg.wakeWords, ...(this.guests || [])];
    const alt = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    this.wakeRe = new RegExp(`(?:^|[\\s,.!?])(${alt})(?=$|[\\s,.!?'])`, 'g');
    this.nameLastRe = new RegExp(`\\b(wake|make|walk|back) ?up\\W*(\\w+\\W*)?(${alt})\\b`);
  }

  /** More names that wake it: the agent of another computer in view, whose turn what is said becomes. */
  setGuests(names) {
    const next = (names || []).map((n) => String(n).toLowerCase().trim()).filter((n) => n && !this.cfg.wakeWords.includes(n));
    if (next.join() === (this.guests || []).join()) return;
    this.guests = next;
    this.setNames();
    if (next.length) log(`listener: also wakes to ${next.join(', ')}`);
  }

  setConversation(on) {
    if (on !== this.conversationMode) log(`listener: conversation mode ${on ? 'on' : 'off'}`);
    this.conversationMode = on;
    this.ears.setAwake(on);
    this.syncTurn();
  }

  /** Smart end of speech on or off: the model's worker and the audio it hears, while awake. */
  syncTurn() {
    if (!this.turn) return;
    const want = this.conversationMode && this.turn.wanted;
    if (want) this.turn.start();
    else if (!this.turn.wanted) this.turn.stop();
    if (this.ears.wantPcm) this.ears.wantPcm('turn', want);
  }

  /** How long after the voice stops the recogniser's words are complete. */
  settleSeconds() {
    return this.cfg.sttEngine === 'elevenlabs' && this.conversationMode ? SETTLE_S.elevenlabs : SETTLE_S[this.cfg.appleSpeech] || SETTLE_S.instant;
  }

  /** Is the model there to ask? Otherwise the timer decides. */
  get smart() {
    const t = this.turn;
    return !!(t && t.wanted && t.ready && t.hasAudio() && !(this.conversationMode && this.cfg.requireEndWord));
  }

  get jarvisSpeaking() { return this._speaking; }
  set jarvisSpeaking(v) {
    const was = this._speaking;
    this._speaking = v;
    // He stopped talking: drop whatever was buffered meanwhile (his own voice).
    if (was && !v && !this.muted && this.armedAt === null) this.restart();
  }

  setMuted(on) {
    this.muted = on;
    this.ears.mute(on);
    this.resetArming();
  }

  restart() {
    clearTimeout(this.timer);
    this.timer = null;
    this.resetArming();
    this.lastText = '';
    this.carry = '';
    this.lastFresh = '';
    this.ears.reset();
  }

  /**
   * The recogniser started a fresh task. Classic dictation does this after
   * every short pause, so a command in progress keeps what was heard so far
   * and the new task's words are added after it.
   */
  taskRestarted() {
    this.lastFresh = '';
    if (this.armedAt !== null && this.lastText.trim()) {
      this.carry = this.lastText;
      return;
    }
    this.carry = '';
    this.resetArming();
  }

  resetArming() {
    this.armedAt = null;
    this.thinkingLogged = false;
    this.heldForThought = false;
    this.prefixLen = 0;
    this.ears.armed(false);
  }

  arm(prefixLen, byName) {
    this.armedAt = Date.now();
    this.prefixLen = prefixLen;
    if (this.turn) this.turn.mark();
    this.ears.armed(true);
    this.emit('wake', byName);
  }

  lastWake(text) {
    let m, last = null;
    this.wakeRe.lastIndex = 0;
    while ((m = this.wakeRe.exec(text))) last = { start: m.index, end: m.index + m[0].length };
    return last;
  }

  /**
   * While awake, the name only counts when the user addresses the assistant with it, at the start
   * ("Friday, what's next?", "hey Friday"). Names are also ordinary words: "the meeting on Friday".
   */
  addressed(text) {
    this.wakeRe.lastIndex = 0;
    const m = this.wakeRe.exec(text);
    if (!m) return null;
    const before = text.slice(0, m.index).trim().split(/\s+/).filter(Boolean);
    return before.length <= 1 && (!before.length || /^(hey|hi|ok|okay|hello|yo|so)\W*$/.test(before[0])) ? { end: m.index + m[0].length } : null;
  }

  handle(text) {
    if (this.muted) return;
    const fresh = text.toLowerCase();
    // After a pause the recogniser can start a new transcript without saying so: words that don't
    // continue the last ones, while a command is being heard, are added to it rather than replacing it.
    if (this.armedAt !== null && this.lastFresh.trim() && fresh.trim() && Date.now() - this.lastChange > 800 && !continues(this.lastFresh, fresh)) {
      log(`listener: the recogniser started over after a pause; keeping '${this.lastText.slice(-40)}'`);
      this.carry = this.lastText;
    }
    if (fresh.trim()) this.lastFresh = fresh;
    const lower = this.carry ? (fresh.trim() ? `${this.carry} ${fresh}` : this.carry) : fresh;
    const changed = lower !== this.lastText;
    if (changed) {
      this.lastText = lower;
      this.lastChange = Date.now();
      // The user goes on after a pause for thought: the model hears from here, not the old fragment and
      // the silence after it, which make a finished sentence sound unfinished.
      if (this.heldForThought) { this.heldForThought = false; if (this.turn && this.armedAt !== null) this.turn.mark(); }
      log(`listener: heard '${lower.slice(-80)}'`);
    }

    // Asleep: "wake up, Jarvis" (name last) wakes him too.
    if (!this.conversationMode && this.armedAt === null && this.nameLastRe.test(lower)) {
      log(`listener: wake (name last) in '${lower.slice(-60)}'`);
      this.emit('command', 'wake up');
      this.restart();
      return;
    }
    if (this.armedAt === null) {
      // While it speaks, "…Friday, stop" can follow the echo of its own voice, so the name counts anywhere.
      const w = this.conversationMode && !this._speaking ? this.addressed(lower) : this.lastWake(lower);
      if (w) {
        log(`listener: wake heard in '${lower.slice(-80)}'`);
        this.arm(w.end, true);
      } else if (this.conversationMode && !this._speaking && lower.trim()) {
        this.arm(0, false);
      } else {
        return;
      }
    }

    const command = this.commandText(lower);
    this.emit('partial', stripEndWord(command, this.cfg.endWords) ?? command);
    const bare = trimPunct(command);
    const quickControl = (!this.conversationMode && (matches(command, WAKE_PHRASES) || matches(command, STANDBY_PHRASES)))
      || (this.conversationMode && CONTROL_WORDS.has(bare));
    if (!this.conversationMode && matches(command, WAKE_PHRASES)) {
      log("listener: command 'wake up' (instant)");
      this.emit('command', 'wake up');
      this.restart();
      return;
    }
    // The recogniser repeats the words it already sent as its final result a second or two after the
    // user stops; that is not more speech, so the pause keeps counting from the last new word.
    if (changed || !this.timer) this.schedule(quickControl || stripEndWord(command, this.cfg.endWords) !== null);
  }

  commandText(lower) {
    if (lower.length < this.prefixLen) return '';
    return trimPunct(lower.slice(this.prefixLen));
  }

  schedule(endWord = false) {
    clearTimeout(this.timer);
    if (!endWord && this.smart) { this.timer = setTimeout(() => this.smartCheck(), SMART_FIRST_MS); return; }
    const wait = endWord ? 0.6 : ((this.conversationMode && this.cfg.requireEndWord) ? 0.5 : this.cfg.commandSilenceSeconds);
    this.timer = setTimeout(() => this.silenceElapsed(), wait * 1000);
  }

  silenceElapsed() {
    this.timer = null;
    if (this.armedAt === null) return;
    const raw = this.commandText(this.lastText);
    const ended = stripEndWord(raw, this.cfg.endWords);
    const command = ended ?? raw;
    const quiet = (Date.now() - this.lastChange) / 1000;
    // "over" mode: silence never sends; only "…over" or a bare control word.
    if (this.conversationMode && this.cfg.requireEndWord && ended === null) {
      const bare = trimPunct(command);
      if (CONTROL_WORDS.has(bare) && quiet >= 1) { log(`listener: control '${bare}'`); this.emit('command', bare); this.restart(); }
      else if (quiet > 120) { log(`listener: no 'over' after 2 min, discarding '${command.slice(0, 60)}'`); this.restart(); }
      else this.schedule();
      return;
    }
    const lastWord = command.split(' ').pop();
    if (ended === null && command.length >= 3 && HANGING.has(lastWord) && quiet < this.cfg.pauseGraceSeconds) {
      this.schedule();          // mid-thought ("and…"): keep waiting
    } else if (command.length >= 3) {
      this.send(command);
    } else if (Date.now() - this.armedAt > 8000) {
      log('listener: wake with no command, disarming');
      this.restart();
    } else {
      this.schedule();
    }
  }

  send(command) {
    log(`listener: command '${command}'`);
    this.emit('command', command);
    this.restart();
  }

  /** The timer's decision, counting the quiet that has already passed. */
  classicAfter(elapsed) {
    const left = Math.max(0, this.cfg.commandSilenceSeconds - elapsed);
    this.timer = setTimeout(() => this.silenceElapsed(), left * 1000);
  }

  /** A short quiet: ask the model whether the user has finished. */
  async smartCheck() {
    this.timer = null;
    if (this.armedAt === null) return;
    const raw = this.commandText(this.lastText);
    const command = stripEndWord(raw, this.cfg.endWords) ?? raw;
    const textQuiet = (Date.now() - this.lastChange) / 1000;
    if (command.length < 3 || !this.smart) {
      if (command.length >= 3) log(`listener: the end-of-speech model can't be asked (${!this.turn ? 'none' : !this.turn.ready ? 'not ready' : !this.turn.hasAudio() ? 'no audio' : 'off'}); using the timer`);
      this.classicAfter(textQuiet);
      return;
    }
    // Never ask while the microphone hears the user (mid-word audio can sound finished), nor before the
    // recogniser has caught up with the last words, or the command would lose its end.
    // Sound that goes on with no new words for NOISE_S is background noise, and stops holding it back.
    const q = this.turn.quietFor(), settle = this.settleSeconds();
    if (q < settle && (q >= 0.25 || textQuiet < Math.max(NOISE_S, settle))) { this.timer = setTimeout(() => this.smartCheck(), 100); return; }
    const token = {};
    this.timer = token;             // new words or a restart replace it; the answer is then stale
    let r = null;
    try { r = await this.turn.predict(); } catch (e) { log(`listener: smart end of speech failed (${e.message}); using the timer`); }
    if (this.timer !== token || this.armedAt === null) return;
    this.timer = null;
    const quiet = (Date.now() - this.lastChange) / 1000;
    if (!r) { this.classicAfter(quiet); return; }
    const limit = HANGING.has(command.split(' ').pop()) ? this.cfg.pauseGraceSeconds : SMART_MAX_S;
    const p = r.p.toFixed(2);
    if (r.p >= SMART_P) { log(`listener: finished (p=${p}, ${r.ms} ms, ${Math.round(quiet * 1000)} ms after the last word)`); this.send(command); return; }
    // Out of patience, unless the microphone is hearing the user right now (new words are on their way);
    // sound that never turns into words (a TV, a fan) only holds it back a few seconds more.
    const talking = this.turn.quietFor() < 0.25;
    if (quiet >= limit && (!talking || quiet >= limit + 3)) { log(`listener: still a pause for thought after ${quiet.toFixed(1)} s (p=${p}); sending`); this.send(command); return; }
    this.heldForThought = true;
    if (!this.thinkingLogged) { this.thinkingLogged = true; log(`listener: pause for thought (p=${p}), still listening`); }
    this.timer = setTimeout(() => this.smartCheck(), SMART_RECHECK_MS);
  }
}

module.exports = { Wake, matches, isCommand, WAKE_PHRASES, SLEEP_PHRASES, STANDBY_PHRASES, CONTROL_WORDS, PUNCT };
