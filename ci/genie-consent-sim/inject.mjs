import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const harness = fileURLToPath(new URL('./probe.js', import.meta.url));
const edit = (path, before, after) => {
  const src = readFileSync(path, 'utf8');
  if (src.split(before).length !== 2) throw new Error('Expected exactly one edit at ' + path);
  writeFileSync(path, src.replace(before, () => after));
};
copyFileSync(harness, 'dist/genie-consent-probe.js');
edit('dist/index.html', '<head>', '<head><script src="/genie-consent-probe.js"></script>');
const swift = 'ios/App/App/SceneDelegate.swift';
edit(swift, 'import Capacitor', 'import Capacitor\nimport WebKit');
edit(swift, '        window?.rootViewController = CAPBridgeViewController()', [
  '        let controller = CAPBridgeViewController()',
  '        window?.rootViewController = controller',
  '        pollConsentProbe(controller, remaining: 100)',
].join('\n'));
edit(swift, '    func scene(_ scene: UIScene, openURLContexts', [
  '    private func pollConsentProbe(_ controller: CAPBridgeViewController, remaining: Int) {',
  '        guard remaining > 0 else { return }',
  '        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {',
  '            guard let view = controller.webView else {',
  '                self.pollConsentProbe(controller, remaining: remaining - 1)',
  '                return',
  '            }',
  '            view.evaluateJavaScript("window.__genieConsentProbe && JSON.stringify(window.__genieConsentProbe)") { value, _ in',
  '                if let result = value as? String, let data = result.data(using: .utf8),',
  '                   let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],',
  '                   let status = object["status"] as? String, status != "running" {',
  '                    let temp = FileManager.default.temporaryDirectory.appendingPathComponent("genie-consent-probe.json")',
  '                    try? data.write(to: temp, options: .atomic)',
  '                    return',
  '                }',
  '                self.pollConsentProbe(controller, remaining: remaining - 1)',
  '            }',
  '        }',
  '    }',
  '',
  '    func scene(_ scene: UIScene, openURLContexts',
].join('\n'));
