/** Voice commands supported when the optional `enableVoiceCommands` toggle is enabled. */
export type VoiceCommand = 'clear' | 'undo' | 'record' | 'stop';

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    readonly [index: number]: SpeechRecognitionResultLike | undefined;
  };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { readonly error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

interface WindowWithSpeech extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

const VOICE_COMMAND_LIST: readonly VoiceCommand[] = ['clear', 'undo', 'record', 'stop'];

/** Pure tolerant matcher for final Web Speech transcripts (`clear`, `undo`, `record`, `stop`). */
export function matchVoiceCommand(transcript: string): VoiceCommand | null {
  const cleaned = transcript.trim().toLowerCase();
  if (!cleaned) {
    return null;
  }
  for (const cmd of VOICE_COMMAND_LIST) {
    if (cleaned.includes(cmd)) {
      return cmd;
    }
  }
  return null;
}

function getRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as WindowWithSpeech;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

/** Return true when the browser exposes the Web Speech API (`SpeechRecognition`). */
export function isSpeechRecognitionSupported(): boolean {
  return getRecognitionCtor() !== null;
}

/**
 * Optional local-only voice command controller using browser `SpeechRecognition`.
 * Ignores interim transcripts and never transmits audio to the backend.
 */
export class SpeechCommandController {
  private recognition: SpeechRecognitionLike | null = null;
  private active = false;

  /** Start listening for final voice commands when supported by the browser. */
  start(onCommand: (command: VoiceCommand) => void, onUnavailable?: () => void): boolean {
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      onUnavailable?.();
      return false;
    }
    this.stop();

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = 'en-US';
    this.active = true;
    this.recognition = recognition;

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (!result || !result.isFinal) {
          continue;
        }
        const transcript = result[0]?.transcript ?? '';
        const matched = matchVoiceCommand(transcript);
        if (matched) {
          onCommand(matched);
        }
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        this.stop();
        onUnavailable?.();
      }
    };

    recognition.onend = () => {
      if (this.active && this.recognition === recognition) {
        try {
          recognition.start();
        } catch {
          this.stop();
        }
      }
    };

    try {
      recognition.start();
      return true;
    } catch {
      this.stop();
      onUnavailable?.();
      return false;
    }
  }

  /** Stop voice command recognition cleanly. */
  stop(): void {
    this.active = false;
    const current = this.recognition;
    this.recognition = null;
    if (current) {
      current.onresult = null;
      current.onerror = null;
      current.onend = null;
      try {
        current.stop();
      } catch {
        // Ignore already-stopped recognition errors.
      }
    }
  }
}
