(() => {
  // Capture, channel and teardown share one lifetime so late async results cannot revive a closed panel.
  class ConversePanel {
    constructor(hook) {
      this.el = hook.el;
      this.copy = JSON.parse(this.el.dataset.converseCopy);
      this.target = JSON.parse(this.el.dataset.converseTarget);
      this.abort = new AbortController();
      this.el.addEventListener("click", (event) => this.click(event), { signal: this.abort.signal });
      document.addEventListener("visibilitychange", () => this.visibility(), { signal: this.abort.signal });
      this.origin = document.activeElement;
      this.field("start").focus();
    }

    field(name) { return this.el.querySelector(`[data-converse-${name}]`); }

    click(event) {
      if (event.target.closest("[data-converse-start], [data-converse-retry]")) this.start();
      // Close ends the run at the click, before the server removes the panel, so a late microphone grant finds it ended.
      if (event.target.closest("[data-converse-end], [data-converse-close]")) this.end();
      if (event.target.closest("[data-converse-resume]")) this.resume();
      if (event.target.closest("[data-converse-refresh]")) this.refresh();
    }

    async start() {
      if (this.run && !this.run.final) return;
      this.release(this.run);
      const run = { id: crypto.randomUUID(), final: false, ending: false };
      this.run = run;
      this.field("start").disabled = true;
      this.field("end").disabled = false;
      this.field("retry").hidden = true;
      this.field("notice").textContent = "Requesting microphone access…";
      try {
        await this.capture(run);
        if (!this.current(run)) return;
        run.transport = window.AiurVoiceTransport.open({
          topic: "voice:converse",
          joinPayload: { v: 1, mode: "converse", surface: "conversation_panel", target: this.target, client_session_id: run.id },
          handlers: {
            state: (frame) => this.state(run, frame),
            transcript: (frame) => this.transcript(run, frame),
            assistant_text: (frame) => this.transcript(run, { ...frame, assistant: true }),
            context_gap: (frame) => this.gap(run, frame),
            session_info: (frame) => this.info(run, frame),
            ended: (frame) => this.reason(run, frame.reason),
            error: (frame) => this.reason(run, frame.code || frame.reason_code)
          },
          onError: () => this.failure(run, "transport_lost"),
          onClose: () => { if (!run.final && !run.ending) this.failure(run, "transport_lost"); }
        });
        await run.transport.joined;
        run.joined = true;
        if (!this.current(run)) return this.release(run);
        this.field("notice").textContent = "";
        this.refreshButton(false);
      } catch (error) {
        const code = error.reason_code || ({ NotAllowedError: "permission_denied", NotFoundError: "no_device" })[error.name] || "unknown";
        this.failure(run, code);
      }
    }

    current(run) { return !!run && this.run === run && !run.final && !run.ending && !this.destroyed; }

    async capture(run) {
      const stream = await window.AiurVoiceCapture.requestMicrophone(window.AiurVoiceCapture.recalledDevice());
      if (!this.current(run) || document.hidden) {
        stream.getTracks().forEach((track) => track.stop());
        if (this.current(run)) throw new Error("Page is hidden.");
        return;
      }
      run.capture = new window.AiurVoiceCapture.Capture(stream, (samples) => {
        if (this.current(run) && run.joined) run.transport.push("audio", { data: window.AiurVoiceCapture.encodePcm16Base64(samples) });
      });
      await run.capture.start(() => this.current(run));
    }

    state(run, frame) {
      if (this.run !== run || this.destroyed) return;
      const name = Object.hasOwn(this.copy.states, frame.state) ? frame.state : "unknown";
      this.field("status").dataset.state = name;
      this.field("status").textContent = this.copy.states[name];
      this.consulting(name === "consulting");
      if (["ended", "error"].includes(name)) this.stopCapture(run);
    }

    consulting(active) {
      clearInterval(this.consultTimer);
      this.field("consult-age").hidden = !active;
      if (!active) return;
      const since = performance.now();
      const render = () => { this.field("consult-age").textContent = `Waiting for the agent: ${Math.floor((performance.now() - since) / 1000)} s`; };
      render();
      this.consultTimer = setInterval(render, 1000);
    }

    reason(run, code) {
      if (this.run !== run || this.destroyed) return;
      const row = Object.hasOwn(this.copy.reasons, code) ? this.copy.reasons[code] : this.copy.reasons.unknown;
      run.final = true;
      this.consulting(false);
      this.refreshButton(true);
      this.stopCapture(run);
      const notice = this.field("notice");
      notice.dataset.copyKey = row.copy_key;
      notice.dataset.retry = row.retry;
      notice.textContent = row.text;
      this.field("retry").hidden = !["now", "later"].includes(row.retry);
      this.field("retry").textContent = row.retry === "later" ? "Retry later" : "Retry";
      this.field("end").disabled = true;
      this.field("start").disabled = row.retry !== "not_applicable";
      this.field("transcript-link").hidden = false;
    }

    failure(run, code) {
      if (this.run !== run || run.final || this.destroyed) return;
      if (run.joined && !run.endSent) { run.endSent = true; run.transport.push("end"); }
      this.reason(run, code);
      this.release(run);
    }

    transcript(run, frame) {
      if (!this.current(run)) return;
      if (!frame.assistant && frame.kind !== "final") {
        this.field("partial").textContent = `You: ${frame.text}`;
        return;
      }
      const turns = this.field("turns");
      if (frame.assistant) {
        run.turns ||= new Map();
        if (!run.turns.has(frame.turn_id)) {
          const turn = this.turn("assistant", "Assistant");
          run.turns.set(frame.turn_id, turn);
          turns.append(turn);
        }
        run.turns.get(frame.turn_id).lastChild.textContent = frame.text;
      } else {
        this.field("partial").textContent = "";
        const turn = this.turn("operator", "You");
        turn.lastChild.textContent = frame.text;
        turns.append(turn);
      }
    }

    turn(role, author) {
      const turn = document.createElement("li");
      turn.className = "aiur-chat__message";
      turn.dataset.role = role;
      const label = document.createElement("span");
      label.className = "aiur-chat__author";
      label.textContent = author;
      const text = document.createElement("p");
      text.className = "aiur-chat__text";
      turn.append(label, text);
      return turn;
    }

    gap(run, frame) {
      if (!this.current(run)) return;
      run.gaps ||= new Set();
      run.gaps.add(frame.message);
      const gaps = this.field("gaps");
      gaps.textContent = [...run.gaps].join(" · ");
      gaps.hidden = false;
    }

    info(run, frame) {
      if (!this.current(run)) return;
      const parts = [`Provider: ${frame.label}`];
      if (frame.cost_estimate_usd !== undefined) parts.push(`Estimated cost: $${Number(frame.cost_estimate_usd).toFixed(2)}`);
      if (frame.minutes_left_today !== undefined) parts.push(`${frame.minutes_left_today} min left today`);
      if (frame.fork_mode === "replay") parts.push("Agent answers use a saved summary");
      const info = this.field("info");
      info.textContent = parts.join(" · ");
      info.hidden = false;
    }

    refreshButton(disabled) {
      const button = this.field("refresh");
      if (button) button.disabled = disabled;
    }

    refresh() {
      const run = this.run;
      if (!this.current(run) || !run.joined) return;
      this.refreshButton(true);
      const notice = (text) => {
        if (!this.current(run)) return;
        this.field("notice").textContent = text;
        this.refreshButton(false);
      };
      const unavailable = () => notice("The agent's briefing refresh is unavailable.");
      run.transport.push("request_briefing", { mode: "refresh" })
        ?.receive("ok", (reply) => notice(reply.text))
        .receive("error", unavailable)
        .receive("timeout", unavailable);
    }

    stopCapture(run) {
      run?.capture?.stop();
      if (run) run.capture = null;
      this.field("resume").hidden = true;
    }

    visibility() {
      if (!document.hidden || !this.current(this.run)) return;
      this.stopCapture(this.run);
      this.field("notice").textContent = "Microphone paused while the page is hidden. The session will end after inactivity.";
      this.field("resume").hidden = false;
    }

    async resume() {
      const run = this.run;
      if (!this.current(run) || run.capture || document.hidden) return;
      this.field("resume").hidden = true;
      try {
        await this.capture(run);
        if (this.current(run)) this.field("notice").textContent = "";
      } catch (_) { this.failure(run, "permission_denied"); }
    }

    end() {
      const run = this.run;
      if (!run || run.final || run.ending) return;
      run.ending = true;
      this.refreshButton(true);
      this.stopCapture(run);
      this.field("end").disabled = true;
      this.field("notice").textContent = "Ending conversation…";
      if (run.joined) { run.endSent = true; run.transport.push("end"); }
      else {
        this.release(run);
        if (!run.transport) {
          run.final = true;
          this.field("start").disabled = false;
          this.field("notice").textContent = "Start cancelled. Your microphone is off.";
        }
      }
    }

    release(run) {
      if (!run) return;
      this.stopCapture(run);
      if (!run.transport || run.releasing) return;
      run.releasing = true;
      const finish = () => {
        if (!run.final && !run.endSent) { run.endSent = true; run.transport.push("end"); }
        run.transport.close();
      };
      if (run.joined) finish();
      else run.transport.joined.then(finish, () => run.transport.close());
    }

    destroy() {
      this.destroyed = true;
      clearInterval(this.consultTimer);
      this.abort.abort();
      this.release(this.run);
      if (this.origin?.isConnected) this.origin.focus();
    }
  }

  window.AiurConversePanelHook = {
    mounted() { this.converse = new ConversePanel(this); },
    destroyed() { this.converse.destroy(); }
  };
})();
