// The language model runs here, off the main thread, so the screen stays smooth while it thinks.
import { WebWorkerMLCEngineHandler } from '../vendor/web-llm.js';
const handler = new WebWorkerMLCEngineHandler();
self.onmessage = message => handler.onmessage(message);
