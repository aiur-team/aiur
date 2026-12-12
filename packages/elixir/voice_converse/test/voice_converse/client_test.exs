defmodule VoiceConverse.ClientTest do
  use ExUnit.Case, async: true

  @client Path.expand("../../priv/static/voice_converse_client.js", __DIR__)

  test "uncertain delivery can be cleared and confirmed cards disappear" do
    script = ~S'''
    import assert from 'node:assert/strict';
    import { pathToFileURL } from 'node:url';
    const { VoiceConverseClient } = await import(pathToFileURL(process.argv[1]));
    class Element {
      constructor() { this.children = []; this.handlers = {}; this.removed = false; }
      append(...items) { this.children.push(...items); }
      addEventListener(name, callback) { this.handlers[name] = callback; }
      remove() { this.removed = true; }
    }
    globalThis.document = { createElement: () => new Element(), querySelector: () => null };
    const container = new Element();
    const sent = [];
    const client = new VoiceConverseClient({ url: '', target: {}, draftContainer: container });
    client.send = frame => sent.push(frame);
    client.renderDraft({ draft_id: 'unknown', status: 'unknown', text: 'Why?' });
    const uncertain = container.children[0];
    assert.equal(uncertain.children.length, 2);
    assert.match(uncertain.children[0].textContent, /delivery is uncertain/);
    const [clear] = uncertain.children[1].children;
    assert.equal(uncertain.children[1].className, 'aiur-card__actions');
    assert.equal(clear.textContent, 'Clear');
    assert.equal(clear.className, 'aiur-button aiur-button--ghost');
    clear.handlers.click();
    assert.deepEqual(sent, [{ type: 'discard_draft', draft_id: 'unknown' }]);
    client.renderDraft({ draft_id: 'confirmed', status: 'proposed', text: 'Why?' });
    const proposed = container.children[1];
    client.updateDraft({ draft_id: 'confirmed', status: 'confirmed' });
    assert.equal(proposed.removed, true);
    assert.equal(client.drafts.has('confirmed'), false);
    '''

    assert {"", 0} = System.cmd("node", ["--input-type=module", "-e", script, @client], stderr_to_stdout: true)
  end
end
