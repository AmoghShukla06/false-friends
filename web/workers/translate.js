// Translates a pattern off the main thread (src/translate.js), then runs the source and the proved
// translation in this browser's JavaScript on the probe strings and the strings the proof built.
// Python's side is checked by the page, where Pyodide runs.
import { translate } from '../../src/translate.js';
import { jsFlags } from '../../src/options.js';
import { PROBES } from '../../src/probes.js';

self.onmessage = ({ data: { pattern, from, python, config } }) => {
  try {
    const report = translate(pattern, { ...config, from, python });
    if (report.ok) {
      report.strings = [...new Set([...(report.samples ?? []), ...PROBES])];
      const fromPython = from === 'python';
      const js = fromPython ? report.translation : pattern;
      const regex = new RegExp(js, fromPython ? report.flags : jsFlags(config));
      report.jsAnswers = report.strings.map((text) => regex.test(text));
    }
    delete report.config?.limits;
    self.postMessage({ report });
  } catch (error) {
    self.postMessage({ error: String(error?.message ?? error) });
  }
};
