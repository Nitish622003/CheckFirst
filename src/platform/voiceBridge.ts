export interface SpeechRecognitionController {
  stop: () => void;
}

interface BrowserSpeechResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: BrowserSpeechResultEvent) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isVoiceDictationSupported(): boolean {
  return getSpeechCtor() !== null;
}

export function startVoiceDictation(options: {
  onResult: (transcript: string) => void;
  onError: (msg: string) => void;
  onEnd: () => void;
}): SpeechRecognitionController | null {
  const Ctor = getSpeechCtor();
  if (!Ctor) {
    options.onError('Voice dictation is not supported in this browser.');
    return null;
  }

  try {
    const rec = new Ctor();
    rec.lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const first = ev.results?.[0]?.[0]?.transcript?.trim();
      if (first) options.onResult(first);
    };
    rec.onerror = (ev) => {
      const code = ev?.error ?? 'unknown';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        options.onError('Microphone permission denied.');
      } else if (code !== 'aborted') {
        options.onError('Could not capture speech — type or paste text.');
      }
    };
    rec.onend = options.onEnd;
    rec.start();
    return {
      stop: () => {
        try {
          rec.stop();
        } catch {
          // Ignore stop errors
        }
      },
    };
  } catch {
    options.onError('Could not start microphone.');
    return null;
  }
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function speakTextAloud(text: string, onEnd?: () => void): boolean {
  if (!isSpeechSynthesisSupported() || !text.trim()) return false;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.slice(0, 600));
    utter.rate = 1;
    utter.pitch = 1;
    if (onEnd) {
      utter.onend = onEnd;
      utter.onerror = onEnd;
    }
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export function stopSpeakingAloud(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}
