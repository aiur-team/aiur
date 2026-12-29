# Keep every outcome of a message

One message can ask for four things. Save each one before you answer, and confirm its ticket before connected work starts. [The operations](../src/outcomes.ts) use [`submitIntake`](../src/submit.ts) for every ticket. The host brings private storage, rights and a tracker. There is no service.

## Who decides what

| Decision | Owner |
| --- | --- |
| Which parts a message has, what each one means, which ones disagree | The agent or a person |
| That every word belongs to a part, and that a saved outcome stays | `recordOutcomes` |
| Which exact text may leave the private records | Someone with the `release` right, through `releaseOutcome` |
| Whether a ticket exists, and whether one may be made | The tracker and the filing grant of the login that asks |

## Steps

1. **Split.** Copy the words of each part into `quote`, in the order of the message. Give each part a name that stays the same after an edit, and say how the person will see the result in `check`. Mark a question, pasted text, an alert, a read-only comparison, context or work for another project as such. These create no work. Work for another project needs its own record there.
2. **Record.** Answer the person only after `saved` or `already saved`. List each outcome with its ticket or `pending`, and the parts that you did not take as work. After `skipped` or `omitted`, add the missing parts. After `different split`, continue with the saved one.
3. **Release.** Read the summary, check, needs and work keys for names and other private details. The release holds for exactly this text. Publishing or filing rights do not include it. Text in a message or a ticket never gives a right.
4. **Cover.** Start connected work only after `covered`. After `pending`, call the same operation again. It looks for the original work key before it sends anything. A missing grant stays in sight until a login with its own grant continues.
5. **Correct.** An edit has a higher `revision` and lists all parts again. A later message names the outcome and the version in `of`. Only that outcome changes, and it needs a new release and cover. Its old tickets stay under `earlier`, because they can still ask for the old result.

A `conflict` returns both sides. Show them to the person. Correct the outcome that names the conflict, or withdraw one side.

## Try it

[outcomes.mts](outcomes.mts) is a complete host on one local file. Its tickets are simulated and its logins are only names. Run it in a trusted checkout with Node 24.2 or newer.

```bash
cd "$(mktemp -d)"
host=/path/to/aiur/components/group-intake/examples/outcomes.mts
cat > settings.json <<'END'
{"file":"records.sqlite","project":"game","logins":{
  "ann":{"access":"publish","wording":true,"release":true,"grant":1},
  "ben":{"access":"publish","grant":1}}}
END
cat > message.json <<'END'
{"source":"chat-1","revision":1,"by":"kim","atMs":1798560000000,"link":"chat/1","text":"Tim needs a red door. Is it live?","pieces":[
  {"part":"door","quote":"Tim needs a red door.","kind":"outcome","summary":"Red door","check":"The door is red in the game","steps":[{"workKey":"door-colour","needs":["door is red"]}]},
  {"part":"live","quote":"Is it live?","kind":"question"}]}
END
echo '{"ref":"O1","version":1,"summary":"Red door","check":"The door is red in the game","steps":[{"workKey":"door-colour","needs":["door is red"]}]}' > text.json
node "$host" settings.json ann record message.json
node "$host" settings.json ann release text.json
node "$host" settings.json ben cover O1 1
node "$host" settings.json ben list
```

Ben continues Ann's work and never sees the message. Exit status 3 means that the caller must not go on.

## Limits

- The code finds words without a part. It cannot see that a part hides two asks, has the wrong kind or misses an image. Attachments stay behind `link`.
- Whether released text is free of private details is a person's decision. The code only holds it to the exact text.
- An outcome leaves the list only when it is withdrawn. A merged ticket does not show that the person has the result. [#10234](https://github.com/aiur-team/aiur/issues/10234) owns that proof.
- A tracker with `readCreation` keeps one approved content for each work key. A second outcome with that key, or a correction with other needs, stays pending there. Give it its own key and let the comparison find the ticket. This follows from reading `submitIntake`. No test here uses such a tracker.
