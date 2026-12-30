import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = file => readFileSync('app/' + file, 'utf8');
const app = source('native/AgentAppIntents.swift');
const widgets = source('native/AgentWidgets.swift');
const selections = source('modules/agent-native/ios/WidgetSelections.swift');
const plugin = source('plugins/withAgentWidgets.cjs');

test('AppIntents have literal localized metadata for extraction (ITMS-90626)', () => {
  const swift = [app, widgets, selections].join('\n');
  const intents = [...swift.matchAll(/struct (\w+): (?:AppIntent|WidgetConfigurationIntent) \{([\s\S]*?)\n\}/g)];
  assert.equal(intents.length, 7);
  for (const [, name, body] of intents) {
    assert.match(body, /static var title: LocalizedStringResource = "[^"\\]+"/, name);
    assert.match(body, /static var description = IntentDescription\("[^"\\]+"\)/, name);
    for (const [parameter] of body.matchAll(/@Parameter[^\n]+/g))
      assert.match(parameter, /@Parameter\(title: "[^"\\]+"/, name);
  }
  for (const [, phrases] of app.matchAll(/phrases: \[([^\]]+)\]/g))
    for (const [phrase] of phrases.matchAll(/"[^"]+"/g))
      assert.equal(phrase.split('\\(.applicationName)').length, 2);
});
test('only app shortcuts import AgentNative and extension sources share widget identifiers', () => {
  assert.deepEqual(app.match(/^.*import AgentNative$/gm), ['internal import AgentNative']);
  assert.doesNotMatch(widgets + selections, /import AgentNative/);
  assert.match(plugin, /intentFile = "AgentAppIntents.swift"/);
  for (const file of ['AgentWidgets.swift', 'AgentShared.swift', 'WidgetSelections.swift']) {
    assert.ok(plugin.includes('path.join(dir, "' + file + '")'));
    assert.ok(plugin.match(/for \(const file of \[([^\]]+)\]/)?.[1].includes('"' + file + '"'));
  }
  const kinds = [...widgets.matchAll(/AppIntentConfiguration\(kind: "(\w+)", intent: (\w+)\.self/g)];
  assert.deepEqual(kinds.map(m => m[1]).sort(), ['botCard', 'buttonGrid', 'chart', 'metric']);
  for (const [, kind, intent] of kinds) {
    assert.ok(selections.includes('case "' + kind + '": id = info.widgetConfigurationIntent(of: ' + intent + '.self)'));
    assert.ok(selections.includes('$0.kind == "' + kind + '"'));
    assert.ok(widgets.includes('AgentWidgetView(entry: $0, kind: "' + kind + '")'));
  }
});
