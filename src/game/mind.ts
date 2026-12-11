// The local mind pool. It runs the GGUF model that sits in the project folder
// (or the same model from Hugging Face) in several workers at once, so a few
// people can think while the others live by the rules. Nothing is uploaded.

import { Wllama } from '@wllama/wllama';

export type MindState = 'off' | 'loading' | 'ready' | 'error';

type Listener = () => void;

export const MODEL_FILE = 'qwen2.5-1.5b-instruct-q4_k_m.gguf';
export const MODEL_URL = `${import.meta.env.BASE_URL}models/${MODEL_FILE}`;
export const MODEL_REPO = 'Qwen/Qwen2.5-1.5B-Instruct-GGUF';

const STORE_ON = 'imperium.mind.on';
const STORE_SIZE = 'imperium.mind.size';

class MindPool {
  state: MindState = 'off';
  message = 'The local mind is off. People live by the rules.';
  progress = 0;
  size = 1;
  tiny = false;
  /** Which path loaded the model: local file, picked file, or Hugging Face. */
  source: 'file' | 'local' | 'remote' | null = null;
  private engines: Wllama[] = [];
  private chains: Promise<void>[] = [];
  private turn = 0;
  private listeners = new Set<Listener>();
  private file: File | null = null;

  constructor() {
    const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
    this.tiny = params.get('model') === 'tiny';
    const stored = typeof localStorage !== 'undefined' ? Number(localStorage.getItem(STORE_SIZE) ?? '') : NaN;
    const wanted = Number(params.get('minds') ?? (Number.isFinite(stored) && stored > 0 ? stored : 1));
    this.size = Math.min(3, Math.max(1, wanted));
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(state: MindState, message: string, progress = this.progress): void {
    this.state = state;
    this.message = message;
    this.progress = progress;
    for (const fn of this.listeners) fn();
  }

  get ready(): boolean {
    return this.engines.length > 0;
  }

  get voices(): number {
    return this.engines.length;
  }

  remember(on: boolean): void {
    try {
      localStorage.setItem(STORE_ON, on ? '1' : '0');
      localStorage.setItem(STORE_SIZE, String(this.size));
    } catch {
      /* private mode */
    }
  }

  /** Pick the model the player chose from disk. */
  useFile(file: File): void {
    this.file = file;
  }

  async start(): Promise<boolean> {
    if (this.state === 'loading' || this.ready) return this.ready;
    this.set('loading', 'Looking for the model', 0);
    let source: 'file' | 'local' | 'remote' = this.file ? 'file' : 'local';
    if (this.tiny) source = 'remote';
    else if (source === 'local' && !(await this.localExists())) source = 'remote';

    for (let i = 0; i < this.size; i++) {
      try {
        const engine = new Wllama(
          { default: `${import.meta.env.BASE_URL}wllama.wasm` },
          { suppressNativeLog: true }
        );
        await this.loadInto(engine, source, i);
        this.engines.push(engine);
        this.chains.push(Promise.resolve());
        this.set(
          'loading',
          `Mind ${this.engines.length} of ${this.size} is awake`,
          this.engines.length / this.size
        );
      } catch (error) {
        console.error('mind worker failed', error);
        if (this.engines.length === 0) {
          const reason = error instanceof Error ? error.message : String(error);
          this.set('error', `The model did not load: ${reason.slice(0, 90)}`);
          return false;
        }
        break;
      }
    }
    this.set(
      'ready',
      `${this.engines.length} local ${this.engines.length === 1 ? 'mind' : 'minds'} awake`,
      1
    );
    return true;
  }

  private async localExists(): Promise<boolean> {
    try {
      const head = await fetch(MODEL_URL, { method: 'HEAD' });
      return head.ok;
    } catch {
      return false;
    }
  }

  private async loadInto(engine: Wllama, source: 'file' | 'local' | 'remote', index: number): Promise<void> {
    const onProgress = ({ loaded, total }: { loaded: number; total: number }) => {
      const share = total > 0 ? loaded / total : 0;
      this.set(
        'loading',
        `Reading the model, ${Math.round(share * 100)}% (mind ${index + 1} of ${this.size})`,
        share
      );
    };
    if (source === 'file' && this.file) {
      this.source = 'file';
      await engine.loadModel([this.file], { n_ctx: 512 });
      return;
    }
    if (source === 'local') {
      this.source = 'local';
      try {
        await engine.loadModelFromUrl(MODEL_URL, { n_ctx: 512, progressCallback: onProgress });
        return;
      } catch (error) {
        console.warn('local model file not usable, trying Hugging Face', error);
      }
    }
    if (this.tiny) {
      this.source = 'remote';
      await engine.loadModelFromHF(
        { repo: 'ggml-org/tiny-llamas', file: 'stories260K.gguf' },
        { n_ctx: 2048, progressCallback: onProgress }
      );
      return;
    }
    this.source = 'remote';
    await engine.loadModelFromHF(
      { repo: MODEL_REPO, file: MODEL_FILE },
      { n_ctx: 512, progressCallback: onProgress }
    );
  }

  stop(): void {
    this.engines = [];
    this.chains = [];
    this.set('off', 'The local mind is off. People live by the rules.', 0);
    this.remember(false);
  }

  /** One short answer from the least busy mind. Null when unavailable. */
  ask(system: string, user: string, maxTokens = 60): Promise<string | null> {
    if (!this.engines.length) return Promise.resolve(null);
    const index = this.turn++ % this.engines.length;
    const engine = this.engines[index];
    return new Promise((resolve) => {
      this.chains[index] = this.chains[index].then(async () => {
        try {
          const out = await engine.createChatCompletion({
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: user }
            ],
            max_tokens: maxTokens,
            temperature: 0.8,
            top_p: 0.9
          });
          const text = out.choices?.[0]?.message?.content ?? '';
          resolve(String(text).trim());
        } catch (error) {
          console.warn('mind could not answer', error);
          resolve(null);
        }
      });
    });
  }
}

export const mind = new MindPool();

/** Trim a model answer to one or two clean sentences. */
export function cleanLine(text: string | null, limit = 180): string {
  if (!text) return '';
  let line = text.replace(/\s+/g, ' ').trim();
  line = line.replace(/^["'\u201c]|["'\u201d]$/g, '');
  line = line.replace(/^(sure|of course|absolutely|certainly)[,.]?\s+/i, '');
  line = line.replace(/\b(as an ai|language model|i cannot|i'm sorry)\b.*$/i, '').trim();
  if (line.length > limit) {
    const cut = line.slice(0, limit);
    const stop = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('!'), cut.lastIndexOf('?'));
    line = stop > 40 ? cut.slice(0, stop + 1) : cut.replace(/[ ,;:]+\S*$/, '') + '.';
  }
  return line;
}
