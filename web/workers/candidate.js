// Checks a hand-written portable version off the main thread (src/candidate.js), then runs the
// original and the candidate in this browser's real JavaScript on the string that splits them.
import { judgeCandidate } from '../../src/candidate.js';
import { jsFlags } from '../../src/options.js';

self.onmessage = ({ data: { original, candidate, python, config } }) => {
  try {
    const report = judgeCandidate(original, candidate, { python, config });
    const unchanged = report.proofs?.javascriptUnchanged;
    if (unchanged?.verdict === 'different') {
      const said = (pattern) => {
        try {
          return new RegExp(pattern, jsFlags(config)).test(unchanged.witness);
        } catch {
          return null;
        }
      };
      report.live = { witness: unchanged.witness, original: said(original), candidate: said(candidate),
        suggested: report.suggested == null ? null : said(report.suggested) };
    }
    self.postMessage({ report });
  } catch (error) {
    self.postMessage({ error: String(error?.message ?? error) });
  }
};
