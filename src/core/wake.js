// Wake-word and turn-taking logic on top of the transcript stream.
//
// Asleep: only "Jarvis, wake up" (or "wake up, Jarvis") does anything. The name is the assistant's
// (cfg.wakeWords): JARVIS, FRIDAY, KAREN, EDITH or VISION.
// Awake (conversation mode): every utterance is a command. It is sent after
// a pause, sooner when it ends with "over", later when the last word sounds
// unfinished ("and…").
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

function stripEndWord(command, endWords) {
  const t = trimPunct(command.toLowerCase());
  for (const w of endWords) if (t === w || t.endsWith(' ' + w)) return trimPunct(t.slice(0, t.length - w.length));
  return null;
}

class Wake extends EventEmitter {
  constructor(cfg, ears) {
    super();
    this.cfg = cfg;
    this.ears = ears;
    this.conversationMode = false;
    this._speaking = false;
    this.muted = false;
    this.armedAt = null;
    this.prefixLen = 0;
    this.lastText = '';
    this.carry = '';          // text from a recognition task that ended mid-command
    this.lastChange = Date.now();
    this.timer = null;
    this.setNames();
    ears.on('text', (t, f) => this.handle(t, f));
    ears.on('restarted', () => this.taskRestarted());
    // The LiveKit voice: whole turns, already ended by its turn detector.
    this.turnText = '';
    ears.on('turn', (t) => this.turn(t));
    ears.on('heard', (t) => this.heard(t));
    ears.on('user', (s) => this.userState(s));
  }

  /** The user started or stopped talking (LiveKit voice). Awake, the HUD shows JARVIS listening. */
  userState(state) {
    if (this.muted) return;
    clearTimeout(this.dropTimer);
    if (state === 'speaking') {
      if (this.conversationMode && !this._speaking && this.armedAt === null) { this.armedAt = Date.now(); this.prefixLen = 0; this.emit('wake', false); }
    } else if (this.armedAt !== null) {
      // Noise, or words Whisper couldn't make out: no turn comes, so stop showing JARVIS listening.
      this.dropTimer = setTimeout(() => { if (!this.nameOnly) { this.resetArming(); this.turnText = ''; this.emit('dropped'); } }, 7000);
    }
  }

  /** One stretch of speech within a turn: the HUD shows it as it comes. */
  heard(text) {
    if (this.muted) return;
    this.turnText = this.turnText ? `${this.turnText} ${text}` : text;
    this.lastHeard = Date.now();
    if (this.conversationMode) this.emit('partial', trimPunct(this.turnText.toLowerCase()));
  }

  /**
   * A finished turn (LiveKit voice): the same rules as the running transcript, without the pause to
   * wait for. Asleep, only a turn with the name (or "wake up, Jarvis") counts; "Jarvis" alone waits
   * 8 s for the command in the next turn.
   */
  turn(text) {
    clearTimeout(this.dropTimer);
    this.turnText = '';
    if (this.muted) return;
    const lower = String(text).toLowerCase().trim();
    const named = this.nameOnly && this.armedAt !== null && Date.now() - this.armedAt < 8000;
    this.nameOnly = false;
    if (!lower) { this.resetArming(); this.emit('dropped'); return; }
    log(`listener: turn '${lower.slice(-80)}'`);
    // Asleep, "wake up" on its own wakes it too: Whisper can miss the name.
    if (!this.conversationMode && (this.nameLastRe.test(lower) || isCommand(lower, WAKE_PHRASES))) {
      log(`listener: wake in '${lower.slice(-60)}'`);
      this.resetArming();
      this.emit('command', 'wake up');
      return;
    }
    const w = this.conversationMode ? this.addressed(lower) : this.lastWake(lower);
    let start;
    if (w) start = w.end;
    else if (this.conversationMode || named) start = 0;
    else { this.resetArming(); return; }
    if (w) this.emit('wake', true);
    const raw = trimPunct(lower.slice(start));
    const ended = stripEndWord(raw, this.cfg.endWords);
    const command = ended ?? raw;
    if (command.length < 2) {
      // In a conversation (Live on), "Hey Jarvis" alone is a turn of its own: it shows in the chat and
      // gets an answer, instead of waiting silently for a request that may never come.
      if (this.conversationMode) { this.resetArming(); log(`listener: command '${trimPunct(lower)}' (the name alone)`); this.emit('command', trimPunct(lower)); return; }
      this.armedAt = Date.now();
      this.nameOnly = true;
      return;
    }
    this.resetArming();
    if (this.conversationMode && this.cfg.requireEndWord && ended === null && !CONTROL_WORDS.has(trimPunct(command))) {
      log(`listener: no 'over', ignoring '${command.slice(0, 60)}'`);
      this.emit('dropped');
      return;
    }
    log(`listener: command '${command}'`);
    this.emit('command', command);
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
    this.ears.reset();
  }

  /**
   * The recogniser started a fresh task. Classic dictation does this after
   * every short pause, so a command in progress keeps what was heard so far
   * and the new task's words are added after it.
   */
  taskRestarted() {
    if (this.armedAt !== null && this.lastText.trim()) {
      this.carry = this.lastText;
      return;
    }
    this.carry = '';
    this.resetArming();
  }

  resetArming() {
    this.armedAt = null;
    this.prefixLen = 0;
    this.ears.armed(false);
  }

  arm(prefixLen, byName) {
    this.armedAt = Date.now();
    this.prefixLen = prefixLen;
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
    const lower = this.carry ? (fresh.trim() ? `${this.carry} ${fresh}` : this.carry) : fresh;
    const changed = lower !== this.lastText;
    if (changed) {
      this.lastText = lower;
      this.lastChange = Date.now();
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
      log(`listener: command '${command}'`);
      this.emit('command', command);
      this.restart();
    } else if (Date.now() - this.armedAt > 8000) {
      log('listener: wake with no command, disarming');
      this.restart();
    } else {
      this.schedule();
    }
  }
}

module.exports = { Wake, matches, isCommand, WAKE_PHRASES, SLEEP_PHRASES, STANDBY_PHRASES, CONTROL_WORDS, PUNCT };
