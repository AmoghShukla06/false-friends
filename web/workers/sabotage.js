// Calculates the broken model's verdict off the main thread (src/sabotage.js), for "Break the model".
import { brokenVerdict } from '../../src/sabotage.js';

self.onmessage = ({ data: { pattern, options, rule } }) => {
  try {
    self.postMessage({ result: brokenVerdict(pattern, options, rule) });
  } catch (error) {
    self.postMessage({ error: String(error?.message ?? error) });
  }
};
